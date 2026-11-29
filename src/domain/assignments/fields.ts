import type { WorldId } from './types';

/**
 * Themenfelder des Glücksrads in der Reihenfolge der Segmente (im Uhrzeigersinn ab oben).
 * „Kundenauftrag“ ist der Betrieb (erfundener Kunde), alle anderen sind Themenbereiche des Themenkatalogs.
 */
export const FIELD_IDS = [
  'betrieb',
  'gesellschaft',
  'geschichte',
  'wissen',
  'medien',
  'nischen',
  'psychologie',
  'biografie',
  'truecrime',
  'wirtschaft',
  'konflikte',
  'linguistik',
  'sport',
  'kunst',
  'musik',
  'umwelt',
] as const satisfies readonly WorldId[];

/** Voller Name des Feldes (Texte, Ergebniskarte, Screenreader). */
export const FIELD_LABEL: Record<WorldId, string> = {
  betrieb: 'Kundenauftrag',
  gesellschaft: 'Gesellschaft',
  geschichte: 'Geschichte',
  wissen: 'Wissen',
  medien: 'Medien',
  nischen: 'Nischen',
  psychologie: 'Psychologie',
  biografie: 'Biografie',
  truecrime: 'True Crime',
  wirtschaft: 'Wirtschaftsgeschichte',
  konflikte: 'Kriege & Konflikte',
  linguistik: 'Linguistik',
  sport: 'Sport',
  kunst: 'Kunst & Kultur',
  musik: 'Musik',
  umwelt: 'Umwelt & Natur',
};

/** Kurzname für die schmalen Segmente des Rades (höchstens zwei Zeilen). */
export const FIELD_WHEEL_LABEL: Record<WorldId, string[]> = {
  betrieb: ['Kunden-', 'auftrag'],
  gesellschaft: ['Gesellschaft'],
  geschichte: ['Geschichte'],
  wissen: ['Wissen'],
  medien: ['Medien'],
  nischen: ['Nischen'],
  psychologie: ['Psychologie'],
  biografie: ['Biografie'],
  truecrime: ['True Crime'],
  wirtschaft: ['Wirtschafts-', 'geschichte'],
  konflikte: ['Kriege &', 'Konflikte'],
  linguistik: ['Linguistik'],
  sport: ['Sport'],
  kunst: ['Kunst &', 'Kultur'],
  musik: ['Musik'],
  umwelt: ['Umwelt &', 'Natur'],
};

/** Was das Feld in einem Satz bedeutet (Ergebniskarte). */
export const FIELD_HINT: Record<WorldId, string> = {
  betrieb: 'Ein erfundener Betrieb oder Verein braucht einen Film oder eine Recherche.',
  gesellschaft: 'Ein Thema, über das Menschen streiten: Du ordnest Argumente ein.',
  geschichte: 'Ein Ereignis aus der Vergangenheit, sauber belegt.',
  wissen: 'Etwas aus Natur und Technik, verständlich erklärt.',
  medien: 'Ein Thema rund um Medien, Plattformen und Werkzeuge.',
  nischen: 'Ein Hobby oder eine Szene, die nicht jeder kennt.',
  psychologie: 'Ein bekanntes Konzept der Psychologie und die Kritik daran.',
  biografie: 'Die Geschichte hinter einer bekannten Person der Geschichte.',
  truecrime: 'Ein gut dokumentierter Fall aus der Geschichte: Ermittlung, Medien, Gesellschaft.',
  wirtschaft: 'Wie Geld, Märkte und Krisen die Geschichte geprägt haben.',
  konflikte: 'Ein historischer Konflikt: Ursachen, Folgen und Erinnerung.',
  linguistik: 'Wie Sprache entsteht, sich verändert und wirkt.',
  sport: 'Ein Moment oder Thema aus der Sportgeschichte.',
  kunst: 'Ein bekanntes Werk, eine Strömung oder ein Ort der Kultur.',
  musik: 'Ein Stück, eine Epoche oder eine Technik der Musik.',
  umwelt: 'Ein Thema aus Umwelt und Natur, mit aktuellem Stand.',
};
