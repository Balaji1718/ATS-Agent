import { Router } from 'express';
import { z } from 'zod';
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { engineService } from '../services/engine.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import {
  getAdminClient,
  uploadUserFile,
  createSignedDownloadUrl,
  deleteUserFile,
} from '../services/supabase.js';
import { paths, PROJECT_ROOT, supabaseConfig } from '../env.js';
import { AppError } from '../errors.js';
import { log } from '../logger.js';

export const resumeRouter = Router();

const ResumeUploadSchema = z.object({
  filename: z.string().min(1).max(255),
  contentBase64: z.string().min(1),
  title: z.string().max(255).optional(),
  isMaster: z.boolean().default(false),
});

const ALLOWED_EXTENSIONS = ['.tex', '.pdf', '.docx', '.txt'];
const MIME_BY_EXT: Record<string, string> = {
  '.tex': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

// ---------------------------------------------------------------------------
// GET /profile - Candidate profile and deterministic master template health
// ---------------------------------------------------------------------------
resumeRouter.get('/profile', async (_req, res, next) => {
  try {
    const [doctor, check] = await Promise.all([
      engineService.getDoctor(),
      engineService.runCheck(),
    ]);

    res.json({
      masterResume: doctor.masterResume,
      masterResumeExists: doctor.masterResumeExists,
      pdflatexFound: doctor.pdflatexFound,
      evidenceProjects: doctor.evidenceProjects,
      skillsCount: doctor.skillTaxonomyEntries,
      resumeScore: check.score,
      sections: check.sections,
      skillsByCategory: check.skillsByCategory,
      issues: check.issues,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET / - List user's resumes
// ---------------------------------------------------------------------------
resumeRouter.get('/', optionalAuth, async (req, res, next) => {
  try {
    const doctor = await engineService.getDoctor();
    const systemMaster = {
      id: 'system-default-master',
      title: 'Master Resume Template',
      original_filename: doctor.masterResume ? path.basename(doctor.masterResume) : 'master_resume.tex',
      source_format: 'tex',
      is_master: true,
      is_system: true,
      storage_key: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (!req.user || !supabaseConfig.isConfigured) {
      return res.json({ resumes: [systemMaster] });
    }

    const admin = getAdminClient();
    const { data: userResumes, error } = await admin
      .from('resumes')
      .select('*')
      .eq('user_id', req.user.id)
      .order('is_master', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      log.error('Failed to query user resumes', { error: error.message });
      return res.json({ resumes: [systemMaster] });
    }

    const hasUserMaster = (userResumes || []).some((r: any) => r.is_master);
    if (hasUserMaster) {
      systemMaster.is_master = false;
    }

    res.json({
      resumes: [systemMaster, ...(userResumes || [])],
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// POST /upload - Upload a new resume file
// ---------------------------------------------------------------------------
resumeRouter.post('/upload', requireAuth, async (req, res, next) => {
  let tempLocalFile: string | null = null;
  try {
    const parseResult = ResumeUploadSchema.safeParse(req.body);
    if (!parseResult.success) {
      throw new AppError(
        'validation_failed',
        parseResult.error.errors.map((e) => e.message).join(', ')
      );
    }

    const { filename, contentBase64, title, isMaster } = parseResult.data;
    const ext = path.extname(filename).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      throw new AppError(
        'invalid_file_type',
        `Unsupported resume type '${ext}'. Allowed types: ${ALLOWED_EXTENSIONS.join(', ')}.`
      );
    }

    const buffer = Buffer.from(contentBase64, 'base64');
    const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
    if (buffer.length > MAX_SIZE_BYTES) {
      throw new AppError('file_too_large', 'Resume file exceeds the 10MB limit.');
    }

    // Ensure uploads directory exists under PROJECT_ROOT
    if (!existsSync(paths.uploadsRoot)) {
      mkdirSync(paths.uploadsRoot, { recursive: true });
    }

    // Write temporarily to local uploads directory for Python engine extraction
    const uniqueId = crypto.randomUUID();
    const safeExt = ext.replace(/[^a-z0-9.]/g, '');
    const tempFilename = `${req.user!.id}_${uniqueId}${safeExt}`;
    tempLocalFile = path.join(paths.uploadsRoot, tempFilename);
    writeFileSync(tempLocalFile, buffer);

    // Call Python engine op_check to extract text and evaluate ATS parsing
    let checkResult: any = null;
    try {
      checkResult = await engineService.runCheck(`uploads/${tempFilename}`);
    } catch (checkErr: any) {
      log.warn('Engine extraction warning on uploaded resume', { error: checkErr.message });
      // For plain text / tex, fallback to reading file directly
      if (ext === '.tex' || ext === '.txt') {
        checkResult = {
          extractedText: buffer.toString('utf8'),
          score: 80,
          issues: [],
          sections: [],
          skillsByCategory: {},
        };
      } else {
        throw new AppError(
          'extraction_failed',
          `Could not extract text from '${filename}'. Please ensure it is a readable document.`
        );
      }
    }

    const extractedText = checkResult.extractedText || '';
    const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';

    // Upload to Supabase Storage in private bucket
    const uploadRes = await uploadUserFile({
      userId: req.user!.id,
      folder: 'resumes',
      filename,
      buffer,
      contentType: mimeType,
    });

    const admin = getAdminClient();

    // If marked master, clear other masters for this user
    if (isMaster) {
      await admin
        .from('resumes')
        .update({ is_master: false })
        .eq('user_id', req.user!.id);
    }

    // Insert into public.resumes
    const resumeRecord = {
      id: uniqueId,
      user_id: req.user!.id,
      title: title?.trim() || filename,
      original_filename: filename,
      source_format: ext.replace('.', ''),
      storage_key: uploadRes.storageKey,
      extracted_text: extractedText,
      is_master: Boolean(isMaster),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data: insertedResume, error: insertError } = await admin
      .from('resumes')
      .insert(resumeRecord)
      .select()
      .single();

    if (insertError) {
      log.error('Failed to insert resume record', { error: insertError.message });
      throw new AppError('database_error', `Could not save resume: ${insertError.message}`);
    }

    // Insert into public.resume_files
    await admin.from('resume_files').insert({
      id: crypto.randomUUID(),
      user_id: req.user!.id,
      resume_id: uniqueId,
      storage_key: uploadRes.storageKey,
      filename,
      mime_type: mimeType,
      file_size_bytes: buffer.length,
      created_at: new Date().toISOString(),
    });

    res.status(201).json({
      ok: true,
      resume: insertedResume,
      atsCheck: {
        score: checkResult.score,
        issues: checkResult.issues || [],
        sections: checkResult.sections || [],
        skillsByCategory: checkResult.skillsByCategory || {},
      },
    });
  } catch (err) {
    next(err);
  } finally {
    // Note: We retain tempLocalFile in uploads/ for the session so engine can tailor it if selected
  }
});

// ---------------------------------------------------------------------------
// POST /:id/master - Set resume as master
// ---------------------------------------------------------------------------
resumeRouter.post('/:id/master', requireAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const admin = getAdminClient();

    // Verify user ownership
    const { data: target, error: findError } = await admin
      .from('resumes')
      .select('id')
      .eq('id', id)
      .eq('user_id', req.user!.id)
      .single();

    if (findError || !target) {
      throw new AppError('not_found', 'Resume not found or access denied.');
    }

    // Set all other resumes to is_master = false
    await admin
      .from('resumes')
      .update({ is_master: false })
      .eq('user_id', req.user!.id);

    // Set target to is_master = true
    const { data: updated, error: updateError } = await admin
      .from('resumes')
      .update({ is_master: true, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (updateError) {
      throw new AppError('database_error', 'Failed to update master resume.');
    }

    res.json({ ok: true, resume: updated });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GET /:id/download - Get signed download URL
// ---------------------------------------------------------------------------
resumeRouter.get('/:id/download', requireAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const admin = getAdminClient();

    const { data: resume, error } = await admin
      .from('resumes')
      .select('id, user_id, storage_key, original_filename')
      .eq('id', id)
      .eq('user_id', req.user!.id)
      .single();

    if (error || !resume || !resume.storage_key) {
      throw new AppError('not_found', 'Resume not found or access denied.');
    }

    const downloadUrl = await createSignedDownloadUrl(req.user!.id, resume.storage_key, 300);
    res.json({
      ok: true,
      downloadUrl,
      filename: resume.original_filename,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// DELETE /:id - Delete resume and its storage file
// ---------------------------------------------------------------------------
resumeRouter.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const { id } = req.params;
    const admin = getAdminClient();

    const { data: resume, error } = await admin
      .from('resumes')
      .select('id, user_id, storage_key')
      .eq('id', id)
      .eq('user_id', req.user!.id)
      .single();

    if (error || !resume) {
      throw new AppError('not_found', 'Resume not found or access denied.');
    }

    // Remove from storage if key exists
    if (resume.storage_key) {
      await deleteUserFile(req.user!.id, resume.storage_key);
    }

    // Delete associated resume_files records
    await admin.from('resume_files').delete().eq('resume_id', id);

    // Delete from public.resumes
    const { error: delError } = await admin
      .from('resumes')
      .delete()
      .eq('id', id)
      .eq('user_id', req.user!.id);

    if (delError) {
      throw new AppError('database_error', `Could not delete resume: ${delError.message}`);
    }

    res.json({ ok: true, id });
  } catch (err) {
    next(err);
  }
});
