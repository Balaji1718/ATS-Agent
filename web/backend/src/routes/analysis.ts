import { Router } from 'express';
import { z } from 'zod';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { AppError } from '../errors.js';
import { log } from '../logger.js';
import { engineService } from '../services/engine.js';
import { artifactService } from '../services/artifacts.js';
import { historyService, type HistoryRecord } from '../services/history.js';
import { providerManager } from '../services/providers/manager.js';
import { type ProviderId, PROVIDER_IDS, supabaseConfig, paths } from '../env.js';
import { optionalAuth } from '../middleware/auth.js';
import {
  getAdminClient,
  uploadUserFile,
  downloadUserFile,
  createSignedDownloadUrl,
  deleteUserFile,
} from '../services/supabase.js';

export const analysisRouter = Router();

const AnalysisSchema = z.object({
  jdText: z.string().min(10, 'Job description must be at least 10 characters long.'),
  resumePath: z.string().optional(),
  resumeId: z.string().optional(),
  jobUrl: z.string().optional(),
  tailor: z.boolean().default(true),
  compile: z.boolean().default(true),
  topN: z.number().int().min(1).max(5).default(2),
  objectiveOverride: z.string().max(600).optional(),
  aiReview: z.boolean().default(false),
  aiProvider: z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]]).optional(),
});

function generateRunId(): string {
  return crypto.randomUUID();
}

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.tex': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
};

// ---------------------------------------------------------------------------
// POST /api/analysis - Run ATS analysis and optional tailoring
// ---------------------------------------------------------------------------
analysisRouter.post('/', optionalAuth, async (req, res, next) => {
  try {
    const parseResult = AnalysisSchema.safeParse(req.body);
    if (!parseResult.success) {
      throw new AppError(
        'validation_failed',
        parseResult.error.errors.map((e) => e.message).join(', ')
      );
    }

    const {
      jdText,
      resumePath: rawResumePath,
      resumeId,
      jobUrl,
      tailor,
      compile,
      topN,
      objectiveOverride,
      aiReview,
      aiProvider,
    } = parseResult.data;

    let targetResumePath = rawResumePath;
    let validatedResumeId: string | null = null;

    // If a specific resumeId from Supabase was provided, resolve its local path
    if (resumeId && resumeId !== 'system-default-master' && req.user && supabaseConfig.isConfigured) {
      const admin = getAdminClient();
      const { data: userResume } = await admin
        .from('resumes')
        .select('*')
        .eq('id', resumeId)
        .eq('user_id', req.user.id)
        .single();

      if (userResume) {
        validatedResumeId = userResume.id;
        const ext = `.${userResume.source_format || 'tex'}`;
        const localName = `${req.user.id}_${userResume.id}${ext}`;
        const localPath = path.join(paths.uploadsRoot, localName);

        if (!existsSync(localPath) && userResume.storage_key) {
          try {
            const downloaded = await downloadUserFile(req.user.id, userResume.storage_key);
            writeFileSync(localPath, downloaded.buffer);
          } catch (dlErr: any) {
            log.warn('Could not cache remote resume locally; falling back to text', {
              error: dlErr.message,
            });
            if (userResume.extracted_text) {
              writeFileSync(localPath, userResume.extracted_text, 'utf8');
            }
          }
        }

        if (existsSync(localPath)) {
          targetResumePath = `uploads/${localName}`;
        }
      }
    }

    const runId = generateRunId();
    log.info('Starting analysis request', {
      runId,
      tailor,
      compile,
      aiReview,
      aiProvider,
      userId: req.user?.id,
    });

    let scoreReport: any;
    let atsResult: any;
    let beforeReport: any = null;
    let edits: any[] = [];
    let compileResult: any = null;
    let scoreDelta = 0;

    if (tailor) {
      const tailorRes = await engineService.runTailor({
        jdText,
        runId,
        resumePath: targetResumePath,
        topN,
        compile,
        objectiveOverride,
      });
      scoreReport = tailorRes.after;
      beforeReport = tailorRes.before;
      atsResult = tailorRes.after.ats_issues || [];
      edits = tailorRes.edits || [];
      compileResult = tailorRes.compile;
      scoreDelta = tailorRes.scoreDelta || 0;
    } else {
      const analysisRes = await engineService.runAnalysis({
        jdText,
        resumePath: targetResumePath,
        runId,
        topN,
      });
      scoreReport = analysisRes.report;
      atsResult = analysisRes.ats;
    }

    // Determine available local download links based on existing files
    const artifactUrls: Record<string, string> = {};
    const createdArtifactFiles: Array<{ type: string; filepath: string; filename: string }> = [];

    for (const type of ['pdf', 'report', 'json', 'tex', 'log'] as const) {
      try {
        const resolved = artifactService.resolveArtifact(runId, type);
        if (resolved && existsSync(resolved.filepath)) {
          artifactUrls[type] = `/api/analysis/${runId}/artifacts/${type}`;
          createdArtifactFiles.push({ type, filepath: resolved.filepath, filename: resolved.filename });
        }
      } catch {
        // Artifact does not exist for this run
      }
    }

    // Optional advisory AI review (strictly advisory, never alters deterministic scores)
    let aiReviewOutput = null;
    if (aiReview) {
      try {
        aiReviewOutput = await providerManager.generateAdvisoryReview(
          scoreReport.job?.raw_text || jdText,
          scoreReport.resume?.text || '',
          scoreReport,
          aiProvider
        );
      } catch (aiErr: any) {
        log.warn('Advisory review failed, continuing with deterministic analysis', {
          error: aiErr.message,
        });
      }
    }

    // Save record to local history
    const matchedSkills = (scoreReport.skills || []).filter((s: any) => s.status === 'matched');
    const missingSkills = (scoreReport.skills || []).filter((s: any) => s.status === 'missing');
    const selectedProjects = (scoreReport.projects || [])
      .filter((p: any) => p.selected)
      .map((p: any) => p.display_name || p.key);

    const historyRecord: HistoryRecord = {
      id: runId,
      timestamp: new Date().toISOString(),
      jobTitle: scoreReport.job?.title || 'Target Role',
      company: scoreReport.job?.company || 'Company',
      overallScore: scoreReport.overall_estimated_match || 0,
      rawScore: scoreReport.raw_unweighted_score || 0,
      eligibilityPassed: (scoreReport.gates_applied || []).length === 0,
      gatesApplied: scoreReport.gates_applied || [],
      matchedSkillsCount: matchedSkills.length,
      missingSkillsCount: missingSkills.length,
      selectedProjects,
      artifacts: artifactUrls,
      hasPdf: Boolean(artifactUrls.pdf),
      hasTailoredTex: Boolean(artifactUrls.tex),
      hasAiReview: Boolean(aiReviewOutput),
      aiProvider: aiReviewOutput?.provider,
      aiModel: aiReviewOutput?.model,
    };
    historyService.saveRecord(historyRecord);

    // If user is authenticated and Supabase is configured, persist to Supabase
    if (req.user && supabaseConfig.isConfigured) {
      try {
        const admin = getAdminClient();

        // 1. Upload artifacts to private storage bucket under ${userId}/analyses/${runId}/
        for (const art of createdArtifactFiles) {
          try {
            const buffer = readFileSync(art.filepath);
            const ext = path.extname(art.filename).toLowerCase();
            const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
            const uploadRes = await uploadUserFile({
              userId: req.user.id,
              folder: 'analyses',
              filename: `${runId}_${art.filename}`,
              buffer,
              contentType: mimeType,
            });

            // Record in resume_files table
            await admin.from('resume_files').insert({
              id: crypto.randomUUID(),
              user_id: req.user.id,
              resume_id: validatedResumeId,
              analysis_id: runId,
              storage_key: uploadRes.storageKey,
              filename: art.filename,
              mime_type: mimeType,
              file_size_bytes: buffer.length,
              created_at: new Date().toISOString(),
            });
          } catch (artErr: any) {
            log.warn('Failed to upload artifact to Supabase storage', {
              filename: art.filename,
              error: artErr.message,
            });
          }
        }

        // 2. Insert record into public.analyses
        const { error: analysisDbErr } = await admin.from('analyses').insert({
          id: runId,
          user_id: req.user.id,
          resume_id: validatedResumeId,
          job_title: scoreReport.job?.title || 'Target Role',
          company_name: scoreReport.job?.company || 'Company',
          job_url: jobUrl || null,
          job_description: jdText,
          ats_score: scoreReport.overall_estimated_match || 0,
          eligibility_status: (scoreReport.gates_applied || []).length === 0 ? 'eligible' : 'gated',
          result_json: {
            runId,
            report: scoreReport,
            before: beforeReport,
            ats: atsResult,
            edits,
            compile: compileResult,
            artifacts: artifactUrls,
            aiReview: aiReviewOutput,
            scoreDelta,
          },
          created_at: new Date().toISOString(),
        });

        if (analysisDbErr) {
          log.error('Failed to persist analysis to Supabase DB', { error: analysisDbErr.message });
        }
      } catch (dbErr: any) {
        log.error('Supabase analysis persistence error', { error: dbErr.message });
      }
    }

    res.json({
      ok: true,
      runId,
      report: scoreReport,
      before: beforeReport,
      ats: atsResult,
      edits,
      compile: compileResult,
      artifacts: artifactUrls,
      aiReview: aiReviewOutput,
      scoreDelta,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /api/analysis - Retrieve analysis history
// ---------------------------------------------------------------------------
analysisRouter.get('/', optionalAuth, async (req, res) => {
  if (req.user && supabaseConfig.isConfigured) {
    try {
      const admin = getAdminClient();
      const { data: dbAnalyses, error } = await admin
        .from('analyses')
        .select('*')
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false })
        .limit(100);

      if (!error && dbAnalyses && dbAnalyses.length > 0) {
        const history: HistoryRecord[] = dbAnalyses.map((row: any) => {
          const resJson = row.result_json || {};
          const report = resJson.report || {};
          const matchedSkills = (report.skills || []).filter((s: any) => s.status === 'matched');
          const missingSkills = (report.skills || []).filter((s: any) => s.status === 'missing');
          const selectedProjects = (report.projects || [])
            .filter((p: any) => p.selected)
            .map((p: any) => p.display_name || p.key);

          return {
            id: row.id,
            timestamp: row.created_at,
            jobTitle: row.job_title || 'Target Role',
            company: row.company_name || 'Company',
            overallScore: Number(row.ats_score) || 0,
            rawScore: Number(report.raw_unweighted_score) || Number(row.ats_score) || 0,
            eligibilityPassed: row.eligibility_status === 'eligible',
            gatesApplied: report.gates_applied || [],
            matchedSkillsCount: matchedSkills.length,
            missingSkillsCount: missingSkills.length,
            selectedProjects,
            artifacts: resJson.artifacts || {},
            hasPdf: Boolean(resJson.artifacts?.pdf),
            hasTailoredTex: Boolean(resJson.artifacts?.tex),
            hasAiReview: Boolean(resJson.aiReview),
            aiProvider: resJson.aiReview?.provider,
            aiModel: resJson.aiReview?.model,
          };
        });

        return res.json({ history });
      }
    } catch (err: any) {
      log.warn('Failed querying analyses from Supabase; falling back to local history', {
        error: err.message,
      });
    }
  }

  // Fallback to local history
  const history = historyService.getHistory();
  res.json({ history });
});

// ---------------------------------------------------------------------------
// GET /api/analysis/:id - Retrieve specific analysis record
// ---------------------------------------------------------------------------
analysisRouter.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (req.user && supabaseConfig.isConfigured) {
      const admin = getAdminClient();
      const { data: dbAnalysis } = await admin
        .from('analyses')
        .select('*')
        .eq('id', id)
        .eq('user_id', req.user.id)
        .single();

      if (dbAnalysis) {
        return res.json({
          record: dbAnalysis.result_json || dbAnalysis,
        });
      }
    }

    const record = historyService.getRecordById(id);
    if (!record) {
      throw new AppError('not_found', `Analysis run '${id}' not found in history.`);
    }
    res.json({ record });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// DELETE /api/analysis/:id - Delete analysis and associated records
// ---------------------------------------------------------------------------
analysisRouter.delete('/:id', optionalAuth, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (req.user && supabaseConfig.isConfigured) {
      const admin = getAdminClient();

      // Check ownership
      const { data: dbAnalysis } = await admin
        .from('analyses')
        .select('id, user_id')
        .eq('id', id)
        .eq('user_id', req.user.id)
        .single();

      if (dbAnalysis) {
        // Query associated files to remove from storage
        const { data: files } = await admin
          .from('resume_files')
          .select('storage_key')
          .eq('analysis_id', id);

        if (files) {
          for (const f of files) {
            if (f.storage_key) {
              await deleteUserFile(req.user.id, f.storage_key);
            }
          }
        }

        await admin.from('resume_files').delete().eq('analysis_id', id);
        await admin.from('analyses').delete().eq('id', id).eq('user_id', req.user.id);
      }
    }

    historyService.deleteRecord(id);
    res.json({ ok: true, id });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /api/analysis/:id/artifacts/:type - Download artifact file
// ---------------------------------------------------------------------------
analysisRouter.get('/:id/artifacts/:type', optionalAuth, async (req, res, next) => {
  try {
    const { id, type } = req.params;

    // Check if stored in Supabase for authenticated user
    if (req.user && supabaseConfig.isConfigured) {
      const admin = getAdminClient();
      const { data: fileRecord } = await admin
        .from('resume_files')
        .select('storage_key, filename, mime_type')
        .eq('analysis_id', id)
        .eq('user_id', req.user.id)
        .ilike('filename', `%${type === 'report' ? '.md' : '.' + type}`)
        .single();

      if (fileRecord && fileRecord.storage_key) {
        const signedUrl = await createSignedDownloadUrl(req.user.id, fileRecord.storage_key, 300);
        return res.redirect(signedUrl);
      }
    }

    // Fallback to local artifact service
    const resolved = artifactService.resolveArtifact(id, type);
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${resolved.filename}"`);
    res.sendFile(resolved.filepath);
  } catch (err) {
    next(err);
  }
});
