import { createContext, useContext } from 'react';
import type { Locale } from './draft';

export const Language = createContext<Locale>('en');
export const usePortuguese = () => useContext(Language) === 'pt';
