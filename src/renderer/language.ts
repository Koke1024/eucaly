import { createContext, useContext } from 'react';
import { translator, systemLanguage } from '../shared/i18n';

export const TranslationContext = createContext(translator(systemLanguage()));
export const useT = () => useContext(TranslationContext);
