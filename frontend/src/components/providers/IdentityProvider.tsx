'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { generateRandomNick } from '@torbware/shared';

interface IdentityContextType {
  nick: string;
  setNick: (nick: string) => void;
  participantSecret: string;
  clientInstanceId: string;
}

const IdentityContext = createContext<IdentityContextType | null>(null);

const STORAGE_KEYS = {
  nick: 'tt:nick',
  participantSecret: 'tt:participantSecret',
  clientInstanceId: 'tt:clientInstanceId',
};

function generateId(): string {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

export function IdentityProvider({ children }: { children: ReactNode }) {
  const [nick, setNickState] = useState<string>('');
  const [participantSecret, setParticipantSecret] = useState<string>('');
  const [clientInstanceId, setClientInstanceId] = useState<string>('');
  const [isInitialized, setIsInitialized] = useState(false);

  // Initialize identity from localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let storedNick = localStorage.getItem(STORAGE_KEYS.nick);
    let storedSecret = localStorage.getItem(STORAGE_KEYS.participantSecret);
    let storedInstance = localStorage.getItem(STORAGE_KEYS.clientInstanceId);

    // Generate new values if not present
    if (!storedNick) {
      storedNick = generateRandomNick();
      localStorage.setItem(STORAGE_KEYS.nick, storedNick);
    }

    if (!storedSecret) {
      storedSecret = generateId();
      localStorage.setItem(STORAGE_KEYS.participantSecret, storedSecret);
    }

    if (!storedInstance) {
      storedInstance = generateId();
      localStorage.setItem(STORAGE_KEYS.clientInstanceId, storedInstance);
    }

    setNickState(storedNick);
    setParticipantSecret(storedSecret);
    setClientInstanceId(storedInstance);
    setIsInitialized(true);
  }, []);

  const setNick = (newNick: string) => {
    setNickState(newNick);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.nick, newNick);
    }
  };

  if (!isInitialized) {
    return null; // Or a loading state
  }

  return (
    <IdentityContext.Provider 
      value={{ 
        nick, 
        setNick, 
        participantSecret, 
        clientInstanceId 
      }}
    >
      {children}
    </IdentityContext.Provider>
  );
}

export function useIdentity() {
  const context = useContext(IdentityContext);
  if (!context) {
    throw new Error('useIdentity must be used within IdentityProvider');
  }
  return context;
}
