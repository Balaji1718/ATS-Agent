/**
 * Safe artifact resolution and download handling.
 *
 * Enforces:
 * - Strict allowlist of artifact types: 'pdf', 'report', 'json', 'tex', 'log'
 * - Traversal protection: target must reside within the project's output directory
 * - Mime-type headers and clean content-disposition
 */

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { paths, PROJECT_ROOT } from '../env.js';
import { AppError } from '../errors.js';

export type ArtifactType = 'pdf' | 'report' | 'json' | 'tex' | 'log' | 'docx' | 'pdf-revised' | 'docx-revised';

const ALLOWED_EXTENSIONS: Record<ArtifactType, string> = {
  pdf: '.pdf',
  'pdf-revised': '.pdf',
  docx: '.docx',
  'docx-revised': '.docx',
  report: '.md',
  json: '.json',
  tex: '.tex',
  log: '.log',
};

const MIME_TYPES: Record<ArtifactType, string> = {
  pdf: 'application/pdf',
  'pdf-revised': 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'docx-revised': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  report: 'text/markdown; charset=utf-8',
  json: 'application/json; charset=utf-8',
  tex: 'text/plain; charset=utf-8',
  log: 'text/plain; charset=utf-8',
};

export class ArtifactService {
  public resolveArtifact(
    runId: string,
    type: string
  ): { filepath: string; mimeType: string; filename: string } {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(runId)) {
      throw new AppError('bad_request', 'Invalid run ID format.');
    }

    const artifactType = type.toLowerCase() as ArtifactType;
    const ext = ALLOWED_EXTENSIONS[artifactType];
    if (!ext) {
      throw new AppError(
        'bad_request',
        `Unknown artifact type '${type}'. Permitted types: ${Object.keys(ALLOWED_EXTENSIONS).join(', ')}.`
      );
    }

    const webRunDir = path.resolve(paths.webOutputRoot, runId);
    const rootRunDir = path.resolve(paths.outputRoot, runId);

    const candidates = [webRunDir, rootRunDir];
    let resolvedFile: string | null = null;

    for (const dir of candidates) {
      if (!existsSync(dir)) continue;

      // Ensure directory stays within PROJECT_ROOT
      const rel = path.relative(PROJECT_ROOT, dir);
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue;

      try {
        const files = readdirSync(dir);

        // Find file matching target extension
        if (artifactType === 'pdf-revised') {
          const match = files.find((f) => f === 'resume_revised.pdf') || files.find((f) => f.endsWith('.pdf'));
          if (match) resolvedFile = path.join(dir, match);
        } else if (artifactType === 'pdf') {
          // If a revised pdf exists, it may be preferred, otherwise default pdf
          const match = files.find((f) => f === 'resume_revised.pdf') || files.find((f) => f.endsWith('.pdf'));
          if (match) resolvedFile = path.join(dir, match);
        } else if (artifactType === 'docx' || artifactType === 'docx-revised') {
          const match = files.find((f) => f === 'resume_revised.docx' || f.endsWith('.docx'));
          if (match) resolvedFile = path.join(dir, match);
        } else if (artifactType === 'report') {
          const match = files.find((f) => f === 'report.md' || f.endsWith('.md'));
          if (match) resolvedFile = path.join(dir, match);
        } else if (artifactType === 'json') {
          const match = files.find((f) => f === 'analysis_after.json' || f === 'analysis.json' || f.endsWith('.json'));
          if (match) resolvedFile = path.join(dir, match);
        } else if (artifactType === 'tex') {
          const match = files.find((f) => f === 'resume_revised.tex') || files.find((f) => f.endsWith('.tex'));
          if (match) resolvedFile = path.join(dir, match);
        } else if (artifactType === 'log') {
          const match = files.find((f) => f.endsWith('.log'));
          if (match) resolvedFile = path.join(dir, match);
        }
      } catch {
        continue;
      }

      if (resolvedFile && existsSync(resolvedFile)) break;
    }

    if (!resolvedFile || !existsSync(resolvedFile)) {
      throw new AppError(
        'artifact_not_found',
        `Requested ${type.toUpperCase()} artifact not found for run '${runId}'.`
      );
    }

    // Double check path traversal on the resolved file
    const relFile = path.relative(PROJECT_ROOT, resolvedFile);
    if (relFile.startsWith('..') || path.isAbsolute(relFile)) {
      throw new AppError('bad_request', 'Forbidden artifact file location.');
    }

    return {
      filepath: resolvedFile,
      mimeType: MIME_TYPES[artifactType] || 'application/octet-stream',
      filename: path.basename(resolvedFile),
    };
  }
}

export const artifactService = new ArtifactService();
