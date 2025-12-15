import { Server, Socket } from 'socket.io';
import {
  ClientToServerEvents,
  ServerToClientEvents,
  PartyCommand,
  PartyRoute,
  PlaybackStatus,
} from '@torbware/shared';
import { PartyService } from './services/party';
import { JobService } from './services/jobs';
import { LibraryService } from './services/library';

export function setupSocketHandlers(
  io: Server<ClientToServerEvents, ServerToClientEvents>,
  partyService: PartyService,
  jobService: JobService,
  libraryService: LibraryService
): void {
  io.on('connection', (socket: Socket) => {
    console.log(`Client connected: ${socket.id}`);

    // Party creation
    socket.on('party.create', (callback) => {
      const nick = (socket.handshake.query.nick as string) || 'Unknown';
      const participantSecret = (socket.handshake.query.participantSecret as string) || socket.id;
      const clientInstanceId = (socket.handshake.query.clientInstanceId as string) || socket.id;

      const party = partyService.createParty(nick, participantSecret, clientInstanceId);
      const inviteUrl = partyService.getInviteUrl(party.id);

      // Track socket -> participant
      const participantId = party.participants[0].id;
      partyService.setSocketParticipant(socket.id, participantId);

      // Join socket room
      socket.join(`party:${party.id}`);

      // Send response
      callback({ partyId: party.id, inviteUrl });

      // Send initial snapshot
      const snapshot = partyService.getSnapshot(party.id);
      if (snapshot) {
        socket.emit('party.snapshot', snapshot);
      }
    });

    // Party join
    socket.on('party.join', (data) => {
      const { partyId, inviteToken, nick, participantSecret, clientInstanceId } = data;

      // Check if party exists first
      const existingParty = partyService.getParty(partyId);
      if (!existingParty) {
        socket.emit('party.notFound', { 
          partyId, 
          message: 'Party not found. It may have expired or been closed.' 
        });
        return;
      }

      const result = partyService.joinParty(
        partyId,
        inviteToken,
        nick,
        participantSecret,
        clientInstanceId
      );

      if (!result) {
        socket.emit('party.error', { message: 'Invalid invite token or party access denied' });
        return;
      }

      const { party, participant } = result;

      // Track socket -> participant
      partyService.setSocketParticipant(socket.id, participant.id);

      // Join socket room
      socket.join(`party:${party.id}`);

      // Send snapshot to new participant
      const snapshot = partyService.getSnapshot(party.id);
      if (snapshot) {
        socket.emit('party.snapshot', snapshot);
      }

      // Notify room of new participant
      io.to(`party:${party.id}`).emit('party.participants', {
        list: party.participants,
      });
    });

    // Set nick
    socket.on('party.setNick', (data) => {
      const participantId = partyService.getParticipantBySocket(socket.id);
      if (!participantId) return;

      partyService.setNick(participantId, data.nick);
    });

    // Leave party
    socket.on('party.leave', () => {
      handleDisconnect(socket, partyService, io);
    });

    // Set context (Master only)
    socket.on('party.setContext', (data) => {
      const participantId = partyService.getParticipantBySocket(socket.id);
      if (!participantId) return;

      const party = partyService.getPartyByParticipant(participantId);
      if (!party) return;

      partyService.setContext(party.id, participantId, data.route, data.movieId);
    });

    // Execute command (Master only)
    socket.on('party.cmd', (data: PartyCommand) => {
      const participantId = partyService.getParticipantBySocket(socket.id);
      if (!participantId) return;

      const party = partyService.getPartyByParticipant(participantId);
      if (!party) return;

      partyService.executeCommand(party.id, participantId, data);
    });

    // Transfer master
    socket.on('party.transferMaster', (data) => {
      const participantId = partyService.getParticipantBySocket(socket.id);
      if (!participantId) return;

      const party = partyService.getPartyByParticipant(participantId);
      if (!party) return;

      partyService.transferMaster(party.id, participantId, data.toParticipantId);
    });

    // Master report (telemetry)
    socket.on('party.masterReport', (data) => {
      const participantId = partyService.getParticipantBySocket(socket.id);
      if (!participantId) return;

      const party = partyService.getPartyByParticipant(participantId);
      if (!party) return;

      partyService.handleMasterReport(
        party.id,
        participantId,
        data.localPosMs,
        data.status,
        data.buffering
      );
    });

    // Disconnect handling
    socket.on('disconnect', () => {
      console.log(`Client disconnected: ${socket.id}`);
      handleDisconnect(socket, partyService, io);
    });
  });
}

function handleDisconnect(
  socket: Socket,
  partyService: PartyService,
  io: Server
): void {
  const participantId = partyService.removeSocket(socket.id);
  if (!participantId) return;

  const party = partyService.getPartyByParticipant(participantId);
  if (!party) return;

  // Leave socket room
  socket.leave(`party:${party.id}`);

  // Mark participant as offline
  partyService.setParticipantOnline(participantId, false);

  // Leave party
  partyService.leaveParty(participantId);

  // Notify room
  const updatedParty = partyService.getParty(party.id);
  if (updatedParty) {
    io.to(`party:${party.id}`).emit('party.participants', {
      list: updatedParty.participants,
    });
  }
}
