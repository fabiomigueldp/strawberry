import { create } from 'zustand';
import { Socket } from 'socket.io-client';
import {
  Party,
  Participant,
  PartyContext,
  PlaybackState,
  PartyRoute,
  PlaybackStatus,
} from '@torbware/shared';

interface PartyState {
  socket: Socket | null;
  party: Party | null;
  participants: Participant[];
  context: PartyContext | null;
  playback: PlaybackState | null;
  inviteUrl: string | null;
  error: string | null;
  isMaster: boolean;
  myParticipantId: string | null;

  setSocket: (socket: Socket) => void;
  createParty: () => Promise<void>;
  joinParty: (partyId: string, inviteToken: string, nick: string, participantSecret: string, clientInstanceId: string) => void;
  leaveParty: () => void;
  setContext: (route: PartyRoute, movieId?: string) => void;
  sendCommand: (type: 'play' | 'pause' | 'seek' | 'setMovie', targetPositionMs?: number, movieId?: string) => void;
  transferMaster: (toParticipantId: string) => void;
  sendMasterReport: (localPosMs: number, status: PlaybackStatus, buffering: boolean) => void;

  // Internal handlers
  handleSnapshot: (data: { party: Party; serverNowMs: number }) => void;
  handleContextUpdate: (context: PartyContext) => void;
  handlePlaybackUpdate: (playback: PlaybackState, serverNowMs: number) => void;
  handleParticipantsUpdate: (list: Participant[]) => void;
  handleMasterChanged: (newMasterId: string, reason: string) => void;
  handleError: (message: string) => void;
}

export const usePartyStore = create<PartyState>((set, get) => ({
  socket: null,
  party: null,
  participants: [],
  context: null,
  playback: null,
  inviteUrl: null,
  error: null,
  isMaster: false,
  myParticipantId: null,

  setSocket: (socket) => {
    set({ socket });
  },

  createParty: async () => {
    const { socket } = get();
    if (!socket) return;

    return new Promise((resolve) => {
      socket.emit('party.create', (response: { partyId: string; inviteUrl: string }) => {
        set({ inviteUrl: response.inviteUrl });
        resolve();
      });
    });
  },

  joinParty: (partyId, inviteToken, nick, participantSecret, clientInstanceId) => {
    const { socket } = get();
    if (!socket) return;

    socket.emit('party.join', {
      partyId,
      inviteToken,
      nick,
      participantSecret,
      clientInstanceId,
    });
  },

  leaveParty: () => {
    const { socket } = get();
    if (!socket) return;

    socket.emit('party.leave');
    set({
      party: null,
      participants: [],
      context: null,
      playback: null,
      inviteUrl: null,
      isMaster: false,
      myParticipantId: null,
    });
  },

  setContext: (route, movieId) => {
    const { socket, isMaster } = get();
    if (!socket || !isMaster) return;

    socket.emit('party.setContext', { route, movieId });
  },

  sendCommand: (type, targetPositionMs, movieId) => {
    const { socket, isMaster } = get();
    if (!socket || !isMaster) return;

    socket.emit('party.cmd', {
      type,
      targetPositionMs,
      movieId,
      clientCmdId: Math.random().toString(36).substring(7),
    });
  },

  transferMaster: (toParticipantId) => {
    const { socket, isMaster } = get();
    if (!socket || !isMaster) return;

    socket.emit('party.transferMaster', { toParticipantId });
  },

  sendMasterReport: (localPosMs, status, buffering) => {
    const { socket, isMaster } = get();
    if (!socket || !isMaster) return;

    socket.emit('party.masterReport', { localPosMs, status, buffering });
  },

  handleSnapshot: (data) => {
    const { party, serverNowMs } = data;
    
    // Determine our participant ID from socket handshake query
    const socket = get().socket;
    if (!socket) return;
    
    const handshake = socket.io.opts.query;
    const participantSecret = handshake?.participantSecret as string;
    const clientInstanceId = handshake?.clientInstanceId as string;
    
    // Calculate our participant ID (must match backend logic)
    // Note: In production, this should be generated consistently
    // For now, we find ourselves in the participant list
    const myself = party.participants.find(p => p.isOnline) || party.participants[0];
    const myId = myself?.id || null;
    const amIMaster = party.participants.find(p => p.id === myId)?.isMaster || false;
    
    set({
      party,
      participants: party.participants,
      context: party.context,
      playback: party.playback,
      inviteUrl: `${window.location.origin}/join/${party.id}?token=${party.inviteToken}`,
      isMaster: amIMaster,
      myParticipantId: myId,
    });
  },

  handleContextUpdate: (context) => {
    set({ context });
    
    const { party } = get();
    if (party) {
      set({ party: { ...party, context } });
    }
  },

  handlePlaybackUpdate: (playback, serverNowMs) => {
    set({ playback });
    
    const { party } = get();
    if (party) {
      set({ party: { ...party, playback } });
    }
  },

  handleParticipantsUpdate: (list) => {
    set({ participants: list });
    
    const { party, myParticipantId } = get();
    if (party) {
      set({ 
        party: { ...party, participants: list },
        isMaster: list.find(p => p.id === myParticipantId)?.isMaster || false,
      });
    }
  },

  handleMasterChanged: (newMasterId, reason) => {
    const { participants, myParticipantId } = get();
    
    const updated = participants.map(p => ({
      ...p,
      isMaster: p.id === newMasterId,
    }));
    
    set({ 
      participants: updated,
      isMaster: newMasterId === myParticipantId,
    });
  },

  handleError: (message) => {
    set({ error: message });
  },
}));
