import type { Level } from '../chef/rules';

export type AssignmentType = 'video' | 'research' | 'ton' | 'bild' | 'motion';
export type ShotSize = 'totale' | 'halbtotale' | 'halbnah' | 'nah' | 'gross' | 'detail';

export interface VideoSpec {
  aspect: '16:9' | '9:16' | '1:1';
  width: number;
  height: number;
  fps: 25 | 50 | 30 | 24;
  durationSec: number;
  toleranceSec: number;
  loudnessLufs: -14 | -23;
  truePeakMax: -1;
  codec: 'h264' | 'prores';
  fileName: string;
  minShots: number;
  requiredShotSizes: ShotSize[];
  requireJCut: boolean;
  requireLowerThird: boolean;
}

export interface Hook {
  id: string;
  text: string;
  verify: 'auto' | 'self';
  autoRule?: 'longShot8s' | 'bothFormats';
}

export type ResearchTemplateId =
  | 'expose'
  | 'drehplan'
  | 'shotlist'
  | 'rechte'
  | 'kaufberatung'
  | 'formatvergleich'
  | 'meinung'
  | 'geschichte'
  | 'erklaer';

/** Themenbereiche des Themenkatalogs (Phase 1.1, 3b). */
export type ThemaKategorie =
  | 'gesellschaft'
  | 'geschichte'
  | 'wissen'
  | 'medien'
  | 'nischen'
  // Phase 2 (Glücksrad): weitere Themenfelder
  | 'psychologie'
  | 'biografie'
  | 'truecrime'
  | 'wirtschaft'
  | 'konflikte'
  | 'linguistik'
  | 'sport'
  | 'kunst'
  | 'musik'
  | 'umwelt';

/** „Welt“ eines Auftrags: ein erfundener Betrieb oder ein Thema aus einer Kategorie. */
export type WorldId = 'betrieb' | ThemaKategorie;

/** Steckbrief eines erfundenen Kunden (Betrieb, Redaktion, Bildungsträger). */
export interface ClientProfile {
  gegruendet: number;
  mitarbeitende: number;
  ort: string;
  angebot: string;
  werte: string[];
  zielgruppe: string;
  ansprechperson: { name: string; rolle: string };
  besonderheit: string;
  /** Wörter nahe an der Branche (für den Themenbezug der Recherche). */
  synonyme: string[];
}

/** Thema eines Themen-Auftrags (Kopie aus `catalogs/themen.json`). */
export interface AssignmentTopic {
  id: string;
  kategorie: ThemaKategorie;
  titel: string;
  hintergrund: string;
  leitfragen: string[];
  schlagwoerter: string[];
  /** Quellenarten für den Recherche-Einstieg (keine Links). */
  einstieg: string[];
}

export interface Deliverable {
  id: string;
  kind: 'video' | 'research';
  label: string;
  videoSpec?: VideoSpec;
  researchTemplate?: ResearchTemplateId;
}

/**
 * Herkunft eines Auftrags im Glücksrad-Takt. `id` ist der Slot (Datum des Slot-Beginns, `2026-11-23`) oder `start`
 * für den Startauftrag. `auto`: nach 24 h automatisch ausgegeben; `revealed`: die Dreh-Animation wurde schon gezeigt
 * (selbst gedrehte Aufträge sind es sofort).
 */
export interface AssignmentSlot {
  id: string;
  field: WorldId;
  auto: boolean;
  revealed: boolean;
}

export interface Submission {
  at: number;
  evaluationId: string | null;
  isCorrection: boolean;
}

export interface Assignment {
  id: string;
  number: number;
  issuedAt: number;
  deadline: number;
  expiresAt: number;
  /** Frist ohne Urlaub (18:00 nach dem Ausgabetakt); Ursprung für das Neuberechnen bei Urlaub. Fehlt in alten Ständen. */
  baseDeadline?: number;
  level: Level;
  type: AssignmentType | 'kombi';
  /** `profile` fehlt in Ständen vor Phase 1.1 (3b). */
  client: { name: string; branche: string; profile?: ClientProfile };
  occasion: string;
  title: string;
  briefing: string;
  hook: Hook;
  /** Nur bei Themen-Aufträgen (Redaktion statt Betrieb); fehlt in Ständen vor Phase 1.1 (3b). */
  topic?: AssignmentTopic;
  /** Glücksrad-Platz (Phase 2): Slot, gezogenes Themenfeld und ob das Rad von selbst gedreht hat. Fehlt in älteren Ständen. */
  slot?: AssignmentSlot;
  deliverables: Deliverable[];
  shootingNotes: string[];
  status: 'open' | 'submitted' | 'evaluated' | 'expired';
  submissions: Submission[];
  expiredReason?: 'deadline' | 'limit';
}
