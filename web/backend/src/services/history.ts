/**
 * Local filesystem persistence for analysis history.
 *
 * Saves run summaries to output/web/history.json so user can review previous
 * runs, inspect score progressions, and re-download generated artifacts.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { paths } from '../env.js';
import { log } from '../logger.js';

export interface HistoryRecord {
  id: string;
  timestamp: string;
  jobTitle: string;
  company: string;
  overallScore: number;
  rawScore: number;
  eligibilityPassed: boolean;
  gatesApplied: string[];
  matchedSkillsCount: number;
  missingSkillsCount: number;
  selectedProjects: string[];
  artifacts: Record<string, string>;
  hasPdf: boolean;
  hasTailoredTex: boolean;
  hasAiReview: boolean;
  aiProvider?: string;
  aiModel?: string;
}

export class HistoryService {
  private historyFile = paths.historyFile;

  constructor() {
    this.ensureDirectory();
  }

  private ensureDirectory(): void {
    const dir = path.dirname(this.historyFile);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }

  public getHistory(): HistoryRecord[] {
    this.ensureDirectory();
    if (!existsSync(this.historyFile)) {
      return [];
    }
    try {
      const content = readFileSync(this.historyFile, 'utf8');
      const data = JSON.parse(content);
      return Array.isArray(data) ? data : [];
    } catch (err: any) {
      log.error('Failed reading history file', { error: err.message });
      return [];
    }
  }

  public getRecordById(id: string): HistoryRecord | null {
    const records = this.getHistory();
    return records.find((r) => r.id === id) || null;
  }

  public saveRecord(record: HistoryRecord): void {
    this.ensureDirectory();
    const existing = this.getHistory();
    // Prepend new record, deduplicate by id
    const filtered = existing.filter((r) => r.id !== record.id);
    const updated = [record, ...filtered].slice(0, 100); // keep last 100 runs
    try {
      writeFileSync(this.historyFile, JSON.stringify(updated, null, 2), 'utf8');
    } catch (err: any) {
      log.error('Failed writing history file', { error: err.message });
    }
  }

  public deleteRecord(id: string): boolean {
    this.ensureDirectory();
    const existing = this.getHistory();
    const filtered = existing.filter((r) => r.id !== id);
    if (filtered.length !== existing.length) {
      writeFileSync(this.historyFile, JSON.stringify(filtered, null, 2), 'utf8');
      return true;
    }
    return false;
  }
}

export const historyService = new HistoryService();
