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

// Generate participant ID matching server logic (SHA-256, first 12 hex chars)
async function generateParticipantId(secret: string, clientInstanceId: string): Promise<string> {
  const str = `${secret}:${clientInstanceId}`;
  const encoder = new TextEncoder();
  const data = encoder.encode(str);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  return hashHex.slice(0, 12);
}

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
  
  // Track last command to prevent echo loops
  lastCommandRevision: number;
  pendingCommand: boolean;

  setSocket: (socket: Socket) => void;
  setMyParticipantId: (participantSecret: string, clientInstanceId: string) => Promise<void>;
  createParty: () => Promise<void>;
  joinParty: (partyId: string, inviteToken: string, nick: string, participantSecret: string, clientInstanceId: string) => void;
  leaveParty: () => void;
  setContext: (route: PartyRoute, movieId?: string) => void;
  sendCommand: (type: 'play' | 'pause' | 'seek' | 'setMovie', targetPositionMs?: number, movieId?: string) => void;
  transferMaster: (toParticipantId: string) => void;
  sendMasterReport: (localPosMs: number, status: PlaybackStatus, buffering: boolean) => void;
  clearError: () => void;
  clearPendingCommand: () => void;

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
  lastCommandRevision: 0,
  pendingCommand: false,

  setSocket: (socket) => {
    set({ socket });
  },

  setMyParticipantId: async (participantSecret, clientInstanceId) => {
    const id = await generateParticipantId(participantSecret, clientInstanceId);
    set({ myParticipantId: id });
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

  clearPendingCommand: () => {
    set({ pendingCommand: false });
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
    const { socket, isMaster, playback } = get();
    if (!socket || !isMaster) return;

    // Mark pending to ignore server echo
    set({ pendingCommand: true, lastCommandRevision: (playback?.revision ?? 0) + 1 });

    socket.emit('party.cmd', {
      type,
      targetPositionMs,
      movieId,
      clientCmdId: Math.random().toString(36).substring(7),
    });
    
    // Clear pending flag after short delay (allow server to respond)
    setTimeout(() => {
      set({ pendingCommand: false });
    }, 500);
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
    const { myParticipantId } = get();
    
    // Find if current user is master by matching our participant ID
    const myParticipant = party.participants.find(p => p.id === myParticipantId);
    const amIMaster = myParticipant?.isMaster ?? false;
    
    set({
      party,
      participants: party.participants,
      context: party.context,
      playback: party.playback,
      inviteUrl: `${window.location.origin}/join/${party.id}?token=${party.inviteToken}`,
      isMaster: amIMaster,
      isJoining: false,
      error: null,
      partyNotFound: false,
      lastCommandRevision: party.playback.revision,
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
    const { party, isMaster, pendingCommand, lastCommandRevision } = get();
    
    // If master and this is an echo of our own command, ignore it
    if (isMaster && pendingCommand && playback.revision <= lastCommandRevision + 1) {
      set({ lastCommandRevision: playback.revision });
      return;
    }
    
    set({ playback, lastCommandRevision: playback.revision });
    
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
