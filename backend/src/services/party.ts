import { Server } from 'socket.io';
import { nanoid } from 'nanoid';
import * as crypto from 'crypto';
import {
  Party,
  Participant,
  PartyContext,
  PlaybackState,
  PartyRoute,
  PartyCommand,
  PlaybackStatus,
} from '@torbware/shared';
import { getConfig } from '../config';
import { getSecrets } from '../config';

const config = getConfig();

export class PartyService {
  private parties: Map<string, Party> = new Map();
  private participantToParty: Map<string, string> = new Map(); // participantId -> partyId
  private socketToParticipant: Map<string, string> = new Map(); // socketId -> participantId
  private io: Server | null = null;

  // Grace period timers for disconnected masters
  private masterGraceTimers: Map<string, NodeJS.Timeout> = new Map();

  setSocketIO(io: Server): void {
    this.io = io;
  }

  createParty(creatorNick: string, participantSecret: string, clientInstanceId: string): Party {
    const partyId = nanoid(10);
    const inviteToken = this.generateInviteToken(partyId);
    const participantId = this.generateParticipantId(participantSecret, clientInstanceId);

    const now = new Date().toISOString();

    const creator: Participant = {
      id: participantId,
      nick: creatorNick,
      isMaster: true,
      isOnline: true,
      joinedAt: now,
      lastSeenAt: now,
    };

    const party: Party = {
      id: partyId,
      inviteToken,
      createdAt: now,
      masterId: participantId,
      participants: [creator],
      context: {
        route: 'catalog',
        movieId: null,
        revision: 1,
      },
      playback: {
        status: 'idle',
        movieId: null,
        positionBaseMs: 0,
        serverTimeBaseMs: Date.now(),
        revision: 1,
      },
    };

    this.parties.set(partyId, party);
    this.participantToParty.set(participantId, partyId);

    return party;
  }

  private generateInviteToken(partyId: string): string {
    const secrets = getSecrets();
    const hmac = crypto.createHmac('sha256', secrets.inviteSecret);
    hmac.update(partyId);
    return hmac.digest('hex').slice(0, 16);
  }

  private generateParticipantId(secret: string, clientInstanceId: string): string {
    const hash = crypto.createHash('sha256');
    hash.update(`${secret}:${clientInstanceId}`);
    return hash.digest('hex').slice(0, 12);
  }

  validateInviteToken(partyId: string, token: string): boolean {
    const expectedToken = this.generateInviteToken(partyId);
    return crypto.timingSafeEqual(
      Buffer.from(token),
      Buffer.from(expectedToken)
    );
  }

  getParty(partyId: string): Party | null {
    return this.parties.get(partyId) || null;
  }

  getPartyByParticipant(participantId: string): Party | null {
    const partyId = this.participantToParty.get(participantId);
    return partyId ? this.parties.get(partyId) || null : null;
  }

  getInviteUrl(partyId: string): string {
    const party = this.parties.get(partyId);
    if (!party) return '';
    return `${config.server.frontendUrl}/join/${partyId}?token=${party.inviteToken}`;
  }

  joinParty(
    partyId: string,
    inviteToken: string,
    nick: string,
    participantSecret: string,
    clientInstanceId: string
  ): { party: Party; participant: Participant; reconnected: boolean } | null {
    const party = this.parties.get(partyId);
    if (!party) return null;

    if (!this.validateInviteToken(partyId, inviteToken)) {
      return null;
    }

    const participantId = this.generateParticipantId(participantSecret, clientInstanceId);
    const now = new Date().toISOString();

    // Check if participant already exists (reconnection)
    let participant = party.participants.find((p) => p.id === participantId);
    let reconnected = false;

    if (participant) {
      // RECONNECTION LOGIC
      reconnected = true;
      
      // Check if within grace period
      const disconnectedAt = participant.disconnectedAt ? new Date(participant.disconnectedAt).getTime() : 0;
      const gracePeriodMs = config.party.masterDisconnectGrace;
      const isWithinGrace = (Date.now() - disconnectedAt) < gracePeriodMs;

      // Restore online status
      participant.isOnline = true;
      participant.lastSeenAt = now;
      participant.nick = nick;
      delete participant.disconnectedAt;

      // If was Master and within grace period, cancel failover timer and restore Master
      if (participant.isMaster && isWithinGrace) {
        const timer = this.masterGraceTimers.get(partyId);
        if (timer) {
          clearTimeout(timer);
          this.masterGraceTimers.delete(partyId);
          console.log(`Master ${participantId} reconnected within grace period. Session restored.`);
        }
      }
    } else {
      // NEW PARTICIPANT
      participant = {
        id: participantId,
        nick,
        isMaster: false,
        isOnline: true,
        joinedAt: now,
        lastSeenAt: now,
      };
      party.participants.push(participant);
    }

    this.participantToParty.set(participantId, partyId);

    return { party, participant, reconnected };
  }

  leaveParty(participantId: string, permanent: boolean = false): void {
    const partyId = this.participantToParty.get(participantId);
    if (!partyId) return;

    const party = this.parties.get(partyId);
    if (!party) return;

    const participantIndex = party.participants.findIndex((p) => p.id === participantId);
    if (participantIndex === -1) return;

    const participant = party.participants[participantIndex];
    participant.isOnline = false;
    participant.disconnectedAt = new Date().toISOString();

    // If master left, handle transfer with grace period
    if (participant.isMaster) {
      this.handleMasterDisconnect(partyId);
    }

    // Only remove mapping if permanent leave
    if (permanent) {
      this.participantToParty.delete(participantId);
      party.participants.splice(participantIndex, 1);
    }

    // If no participants left, cleanup party
    const onlineCount = party.participants.filter((p) => p.isOnline).length;
    if (onlineCount === 0 && permanent) {
      this.cleanupParty(partyId);
    }
  }

  setParticipantOnline(participantId: string, online: boolean): void {
    const party = this.getPartyByParticipant(participantId);
    if (!party) return;

    const participant = party.participants.find((p) => p.id === participantId);
    if (!participant) return;

    participant.isOnline = online;
    participant.lastSeenAt = new Date().toISOString();

    if (!online && participant.isMaster) {
      this.handleMasterDisconnect(party.id);
    }
  }

  private handleMasterDisconnect(partyId: string): void {
    // Clear existing timer
    const existingTimer = this.masterGraceTimers.get(partyId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    // Start grace period timer
    const timer = setTimeout(() => {
      this.electNewMaster(partyId);
    }, config.party.masterDisconnectGrace);

    this.masterGraceTimers.set(partyId, timer);
  }

  private electNewMaster(partyId: string): void {
    const party = this.parties.get(partyId);
    if (!party) return;

    // Clear the timer
    this.masterGraceTimers.delete(partyId);

    // Find oldest online participant
    const candidates = party.participants
      .filter((p) => p.isOnline && !p.isMaster)
      .sort((a, b) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime());

    if (candidates.length === 0) {
      // No candidates, party is empty
      this.cleanupParty(partyId);
      return;
    }

    const newMaster = candidates[0];
    const oldMaster = party.participants.find((p) => p.isMaster);

    if (oldMaster) {
      oldMaster.isMaster = false;
    }

    newMaster.isMaster = true;
    party.masterId = newMaster.id;

    // Notify clients
    if (this.io) {
      this.io.to(`party:${partyId}`).emit('party.masterChanged', {
        newMasterId: newMaster.id,
        reason: 'Previous master disconnected',
      });

      this.io.to(`party:${partyId}`).emit('party.participants', {
        list: party.participants,
      });
    }
  }

  transferMaster(partyId: string, fromParticipantId: string, toParticipantId: string): boolean {
    const party = this.parties.get(partyId);
    if (!party) return false;

    const fromParticipant = party.participants.find((p) => p.id === fromParticipantId);
    const toParticipant = party.participants.find((p) => p.id === toParticipantId);

    if (!fromParticipant || !toParticipant) return false;
    if (!fromParticipant.isMaster) return false;

    fromParticipant.isMaster = false;
    toParticipant.isMaster = true;
    party.masterId = toParticipant.id;

    // Notify clients
    if (this.io) {
      this.io.to(`party:${partyId}`).emit('party.masterChanged', {
        newMasterId: toParticipant.id,
        reason: 'Master transferred',
      });

      this.io.to(`party:${partyId}`).emit('party.participants', {
        list: party.participants,
      });
    }

    return true;
  }

  private cleanupParty(partyId: string): void {
    const timer = this.masterGraceTimers.get(partyId);
    if (timer) {
      clearTimeout(timer);
      this.masterGraceTimers.delete(partyId);
    }

    this.parties.delete(partyId);
  }

  // Context management
  setContext(partyId: string, participantId: string, route: PartyRoute, movieId?: string): boolean {
    const party = this.parties.get(partyId);
    if (!party) return false;

    const participant = party.participants.find((p) => p.id === participantId);
    if (!participant || !participant.isMaster) return false;

    party.context = {
      route,
      movieId: movieId || null,
      revision: party.context.revision + 1,
    };

    // If changing movie, also update playback
    if (movieId && movieId !== party.playback.movieId) {
      party.playback = {
        status: 'paused',
        movieId,
        positionBaseMs: 0,
        serverTimeBaseMs: Date.now(),
        revision: party.playback.revision + 1,
      };
    }

    // Notify clients
    if (this.io) {
      this.io.to(`party:${partyId}`).emit('party.context', {
        context: party.context,
      });

      if (movieId) {
        this.io.to(`party:${partyId}`).emit('party.playback', {
          playback: party.playback,
          serverNowMs: Date.now(),
        });
      }
    }

    return true;
  }

  // Playback commands
  executeCommand(partyId: string, participantId: string, command: PartyCommand): boolean {
    const party = this.parties.get(partyId);
    if (!party) return false;

    const participant = party.participants.find((p) => p.id === participantId);
    if (!participant || !participant.isMaster) return false;

    const now = Date.now();

    switch (command.type) {
      case 'play':
        party.playback = {
          ...party.playback,
          status: 'playing',
          serverTimeBaseMs: now,
          revision: party.playback.revision + 1,
        };
        break;

      case 'pause':
        // Calculate current position
        const elapsed = party.playback.status === 'playing'
          ? now - party.playback.serverTimeBaseMs
          : 0;
        party.playback = {
          ...party.playback,
          status: 'paused',
          positionBaseMs: party.playback.positionBaseMs + elapsed,
          serverTimeBaseMs: now,
          revision: party.playback.revision + 1,
        };
        break;

      case 'seek':
        if (command.targetPositionMs !== undefined) {
          party.playback = {
            ...party.playback,
            positionBaseMs: command.targetPositionMs,
            serverTimeBaseMs: now,
            revision: party.playback.revision + 1,
          };
        }
        break;

      case 'setMovie':
        if (command.movieId) {
          party.playback = {
            status: 'paused',
            movieId: command.movieId,
            positionBaseMs: 0,
            serverTimeBaseMs: now,
            revision: party.playback.revision + 1,
          };
          party.context = {
            route: 'player',
            movieId: command.movieId,
            revision: party.context.revision + 1,
          };

          // Also emit context change
          if (this.io) {
            this.io.to(`party:${partyId}`).emit('party.context', {
              context: party.context,
            });
          }
        }
        break;
    }

    // Notify clients
    if (this.io) {
      this.io.to(`party:${partyId}`).emit('party.playback', {
        playback: party.playback,
        serverNowMs: now,
      });
    }

    return true;
  }

  // Update nick
  setNick(participantId: string, nick: string): void {
    const party = this.getPartyByParticipant(participantId);
    if (!party) return;

    const participant = party.participants.find((p) => p.id === participantId);
    if (!participant) return;

    participant.nick = nick;

    // Notify clients
    if (this.io) {
      this.io.to(`party:${party.id}`).emit('party.participants', {
        list: party.participants,
      });
    }
  }

  // Socket ID mapping
  setSocketParticipant(socketId: string, participantId: string): void {
    this.socketToParticipant.set(socketId, participantId);
  }

  removeSocket(socketId: string): string | null {
    const participantId = this.socketToParticipant.get(socketId);
    this.socketToParticipant.delete(socketId);
    return participantId || null;
  }

  getParticipantBySocket(socketId: string): string | null {
    return this.socketToParticipant.get(socketId) || null;
  }

  // Snapshot
  getSnapshot(partyId: string): { party: Party; serverNowMs: number } | null {
    const party = this.parties.get(partyId);
    if (!party) return null;

    return {
      party,
      serverNowMs: Date.now(),
    };
  }

  // Master report (telemetry) - ACTIVE ARBITRATION
  handleMasterReport(
    partyId: string,
    participantId: string,
    localPosMs: number,
    status: PlaybackStatus,
    buffering: boolean
  ): void {
    const party = this.parties.get(partyId);
    if (!party) return;

    const participant = party.participants.find((p) => p.id === participantId);
    if (!participant || !participant.isMaster) return;

    participant.lastSeenAt = new Date().toISOString();
    participant.isOnline = true;
    delete participant.disconnectedAt;

    // If master reconnected, cancel grace timer
    const timer = this.masterGraceTimers.get(partyId);
    if (timer) {
      clearTimeout(timer);
      this.masterGraceTimers.delete(partyId);
    }

    // ACTIVE SYNC ARBITRATION
    const now = Date.now();
    
    // Calculate server's theoretical position
    let theoreticalPosMs = party.playback.positionBaseMs;
    if (party.playback.status === 'playing') {
      theoreticalPosMs += (now - party.playback.serverTimeBaseMs);
    }

    // Calculate drift between Master's reality and Server's theory
    const driftMs = Math.abs(localPosMs - theoreticalPosMs);
    const driftTolerance = config.party.masterDriftTolerance;

    // Handle buffering state
    if (buffering && party.playback.status !== 'waiting') {
      // Master is buffering - transition to waiting state
      party.playback = {
        ...party.playback,
        status: 'waiting',
        positionBaseMs: localPosMs,
        serverTimeBaseMs: now,
        revision: party.playback.revision + 1,
      };

      if (this.io) {
        this.io.to(`party:${partyId}`).emit('party.playback', {
          playback: party.playback,
          serverNowMs: now,
        });
      }
      return;
    }

    // Master recovered from buffering
    if (!buffering && party.playback.status === 'waiting') {
      party.playback = {
        ...party.playback,
        status: status,
        positionBaseMs: localPosMs,
        serverTimeBaseMs: now,
        revision: party.playback.revision + 1,
      };

      if (this.io) {
        this.io.to(`party:${partyId}`).emit('party.playback', {
          playback: party.playback,
          serverNowMs: now,
        });
      }
      return;
    }

    // Correct server state if Master has drifted beyond tolerance
    if (driftMs > driftTolerance) {
      console.log(`[SYNC] Correcting drift: ${driftMs}ms. Master=${localPosMs}, Server=${theoreticalPosMs}`);
      
      party.playback = {
        ...party.playback,
        positionBaseMs: localPosMs,
        serverTimeBaseMs: now,
        revision: party.playback.revision + 1,
      };

      // Broadcast correction to all clients
      if (this.io) {
        this.io.to(`party:${partyId}`).emit('party.playback', {
          playback: party.playback,
          serverNowMs: now,
        });
      }
    }
  }
}
