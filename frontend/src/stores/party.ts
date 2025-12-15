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
  partyNotFound: boolean;
  isJoining: boolean;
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
  clearError: () => void;

  // Internal handlers
  handleSnapshot: (data: { party: Party; serverNowMs: number }) => void;
  handleContextUpdate: (context: PartyContext) => void;
  handlePlaybackUpdate: (playback: PlaybackState, serverNowMs: number) => void;
  handleParticipantsUpdate: (list: Participant[]) => void;
  handleMasterChanged: (newMasterId: string, reason: string) => void;
  handleError: (message: string) => void;
  handlePartyNotFound: (partyId: string, message: string) => void;
}

export const usePartyStore = create<PartyState>((set, get) => ({
  socket: null,
  party: null,
  participants: [],
  context: null,
  playback: null,
  inviteUrl: null,
  error: null,
  partyNotFound: false,
  isJoining: false,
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
    if (!socket) {
      set({ error: 'Not connected to server', isJoining: false });
      return;
    }

    // Ensure socket is connected before attempting to join
    if (!socket.connected) {
      set({ error: 'Connecting to server...', isJoining: true });
      
      // Wait for connection then join
      const onConnect = () => {
        socket.off('connect', onConnect);
        socket.emit('party.join', {
          partyId,
          inviteToken,
          nick,
          participantSecret,
          clientInstanceId,
        });
      };
      socket.on('connect', onConnect);
      
      // Timeout after 10 seconds
      setTimeout(() => {
        socket.off('connect', onConnect);
        const { isJoining, party } = get();
        if (isJoining && !party) {
          set({ 
            error: 'Connection timeout. Server may be unreachable.', 
            isJoining: false 
          });
        }
      }, 10000);
      
      return;
    }

    set({ isJoining: true, error: null, partyNotFound: false });
    
    socket.emit('party.join', {
      partyId,
      inviteToken,
      nick,
      participantSecret,
      clientInstanceId,
    });

    // Timeout for join operation
    setTimeout(() => {
      const { isJoining, party } = get();
      if (isJoining && !party) {
        set({ 
          error: 'Failed to join party. Please try again.', 
          isJoining: false 
        });
      }
    }, 5000);
  },

  clearError: () => {
    set({ error: null, partyNotFound: false });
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
      isJoining: false,
      partyNotFound: false,
      error: null,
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
    
    // Determine if current user is master
    // This requires knowing our participant ID from the socket handshake
    const myId = party.participants.find(p => p.isMaster)?.id;
    
    set({
      party,
      participants: party.participants,
      context: party.context,
      playback: party.playback,
      inviteUrl: `${window.location.origin}/join/${party.id}?token=${party.inviteToken}`,
      isMaster: party.participants.find(p => p.isMaster)?.id === myId,
      myParticipantId: myId || null,
      isJoining: false,
      error: null,
      partyNotFound: false,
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
    set({ error: message, isJoining: false });
  },

  handlePartyNotFound: (partyId, message) => {
    set({ 
      error: message, 
      partyNotFound: true, 
      isJoining: false,
      party: null 
    });
  },
}));
