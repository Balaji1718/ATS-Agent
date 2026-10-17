/**
 * Safe adapter for calling the Python ATS engine bridge script.
 *
 * Rules:
 * - Subprocess execution uses explicit argument arrays only (never shell concatenation).
 * - Cwd is locked to PROJECT_ROOT.
 * - Input is serialized JSON to stdin; output is parsed JSON from stdout.
 * - Enforces timeout, error codes, and safe diagnostics.
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { existsSync } from 'node:fs';

import { engine as engineConfig, paths, PROJECT_ROOT, BACKEND_ROOT } from '../env.js';
import { AppError } from '../errors.js';
import { log } from '../logger.js';

export interface BridgeDoctorResponse {
  ok: boolean;
  op: 'doctor';
  python: string;
  projectRoot: string;
  weightsSum: number;
  dimensions: number;
  skillTaxonomyEntries: number;
  evidenceProjects: string[];
  masterResume: string | null;
  masterResumeExists: boolean;
  pdflatex: string | null;
  pdflatexFound: boolean;
  outputDir: string;
  gates: Record<string, number>;
}

export interface BridgeAnalysisResponse {
  ok: boolean;
  op: 'analysis';
  resumePath: string;
  resumeKind: string;
  extractedTextChars: number;
  report: Record<string, any>;
  ats: {
    score: number;
    issues: Array<Record<string, any>>;
    details: Record<string, any>;
  };
  outDir: string | null;
  artifacts: Record<string, string>;
}

export interface BridgeTailorResponse {
  ok: boolean;
  op: 'tailor';
  runId: string;
  resumePath: string;
  before: Record<string, any>;
  after: Record<string, any>;
  edits: Array<Record<string, any>>;
  compile: Record<string, any> | null;
  outDir: string;
  artifacts: Record<string, string>;
  scoreDelta: number;
}

export interface BridgeCheckResponse {
  ok: boolean;
  op: 'check';
  resumePath: string;
  resumeKind?: string;
  extractedText?: string;
  score: number;
  issues: Array<Record<string, any>>;
  details: Record<string, any>;
  sections: string[];
  skillsByCategory: Record<string, string[]>;
}

export interface BridgeCompileResponse {
  ok: boolean;
  op: 'compile_latex';
  runId: string;
  success: boolean;
  pdfPath: string;
  texPath: string;
  pageCount: number;
  fitLevel: number;
  errors: string[];
  warnings: string[];
  notes: string[];
}

export interface BridgeDocxResponse {
  ok: boolean;
  op: 'export_docx';
  runId: string;
  success: boolean;
  docxPath: string;
  sizeBytes: number;
}

export class EngineService {
  private pythonPath: string;
  private bridgeScript: string;

  constructor() {
    const rawPy = engineConfig.pythonPath;
    if (path.isAbsolute(rawPy) && existsSync(rawPy)) {
      this.pythonPath = rawPy;
    } else if (existsSync(path.resolve(PROJECT_ROOT, rawPy))) {
      this.pythonPath = path.resolve(PROJECT_ROOT, rawPy);
    } else if (existsSync(path.resolve(BACKEND_ROOT, rawPy))) {
      this.pythonPath = path.resolve(BACKEND_ROOT, rawPy);
    } else if (existsSync(path.resolve(PROJECT_ROOT, '.venv', 'bin', 'python'))) {
      this.pythonPath = path.resolve(PROJECT_ROOT, '.venv', 'bin', 'python');
    } else if (existsSync(path.resolve(PROJECT_ROOT, '.venv', 'Scripts', 'python.exe'))) {
      this.pythonPath = path.resolve(PROJECT_ROOT, '.venv', 'Scripts', 'python.exe');
    } else {
      this.pythonPath = 'python3';
    }

    const rawBridge = engineConfig.bridgeScript;
    if (path.isAbsolute(rawBridge) && existsSync(rawBridge)) {
      this.bridgeScript = rawBridge;
    } else if (existsSync(path.resolve(PROJECT_ROOT, rawBridge))) {
      this.bridgeScript = path.resolve(PROJECT_ROOT, rawBridge);
    } else if (existsSync(path.resolve(BACKEND_ROOT, rawBridge))) {
      this.bridgeScript = path.resolve(BACKEND_ROOT, rawBridge);
    } else {
      this.bridgeScript = path.resolve(PROJECT_ROOT, 'scripts', 'ats_bridge.py');
    }
  }

  private cachedLatexExists: boolean | null = null;

  public checkPrerequisites(): { pythonExists: boolean; bridgeExists: boolean; latexCompiler: boolean } {
    let pythonExists = false;
    try {
      if (existsSync(this.pythonPath)) {
        pythonExists = true;
      } else if (this.pythonPath === 'python3' || this.pythonPath === 'python') {
        pythonExists = true;
      }
    } catch {
      pythonExists = false;
    }

    if (this.cachedLatexExists === null) {
      try {
        const custom = process.env.PDFLATEX_PATH || process.env.PDFLATEX;
        if (custom && existsSync(custom)) {
          this.cachedLatexExists = true;
        } else {
          const candidates =
            process.platform === 'win32'
              ? [
                  path.join(
                    process.env.LOCALAPPDATA || '',
                    'Programs',
                    'MiKTeX',
                    'miktex',
                    'bin',
                    'x64',
                    'pdflatex.exe'
                  ),
                  'C:\\Program Files\\MiKTeX\\miktex\\bin\\x64\\pdflatex.exe',
                  'C:\\Program Files\\MiKTeX 2.9\\miktex\\bin\\x64\\pdflatex.exe',
                ]
              : [
                  '/usr/bin/pdflatex',
                  '/usr/local/bin/pdflatex',
                  path.join(process.env.HOME || '', '.TinyTeX', 'bin', 'x86_64-linux', 'pdflatex'),
                ];
          this.cachedLatexExists = candidates.some((c) => existsSync(c));
        }
      } catch {
        this.cachedLatexExists = false;
      }
    }

    return {
      pythonExists,
      bridgeExists: existsSync(this.bridgeScript),
      latexCompiler: Boolean(this.cachedLatexExists),
    };
  }

  private async callBridge<T>(payload: Record<string, any>, timeoutMs: number): Promise<T> {
    const { pythonExists, bridgeExists } = this.checkPrerequisites();
    if (!pythonExists) {
      throw new AppError(
        'engine_unavailable',
        `Python interpreter not found at ${this.pythonPath}. Ensure .venv is initialized.`,
        { hint: 'Run .venv\\Scripts\\python.exe or install python virtual environment.' }
      );
    }
    if (!bridgeExists) {
      throw new AppError(
        'engine_unavailable',
        `ATS Bridge script not found at ${this.bridgeScript}.`,
      );
    }

    return new Promise<T>((resolve, reject) => {
      const child = spawn(this.pythonPath, [this.bridgeScript], {
        cwd: PROJECT_ROOT,
        env: {
          ...process.env,
          PYTHONIOENCODING: 'utf-8',
          PYTHONUNBUFFERED: '1',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
        reject(
          new AppError(
            'engine_timeout',
            `ATS engine timed out after ${Math.round(timeoutMs / 1000)} seconds.`,
            { hint: 'LaTeX compilation or large document parsing exceeded the allowed threshold.' }
          )
        );
      }, timeoutMs);

      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');

      child.stdout.on('data', (chunk) => {
        stdout += chunk;
      });

      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        reject(new AppError('engine_error', `Failed to start engine process: ${err.message}`));
      });

      child.on('close', (code) => {
        clearTimeout(timer);
        if (timedOut) return;

        if (stderr.trim()) {
          log.warn('Engine stderr output', { stderr: stderr.slice(0, 1000) });
        }

        if (!stdout.trim()) {
          reject(
            new AppError(
              'engine_error',
              `Engine process terminated with code ${code} without output.`,
              { details: stderr.slice(0, 500) }
            )
          );
          return;
        }

        try {
          const parsed = JSON.parse(stdout);
          if (parsed.ok === false) {
            const errInfo = parsed.error || {};
            reject(
              new AppError(
                errInfo.code === 'missing_field' || errInfo.code === 'empty_field' || errInfo.code === 'invalid_option'
                  ? 'bad_request'
                  : 'engine_error',
                errInfo.message || 'Engine operation failed',
                { details: errInfo.detail || errInfo }
              )
            );
            return;
          }
          resolve(parsed as T);
        } catch (jsonErr) {
          log.error('Failed to parse bridge JSON output', { stdout: stdout.slice(0, 1000) });
          reject(
            new AppError('engine_error', 'Invalid JSON returned from Python engine bridge.', {
              details: stdout.slice(0, 300),
            })
          );
        }
      });

      try {
        child.stdin.write(JSON.stringify(payload));
        child.stdin.end();
      } catch (err: any) {
        clearTimeout(timer);
        reject(new AppError('engine_error', `Failed writing to engine stdin: ${err.message}`));
      }
    });
  }

  public async getDoctor(): Promise<BridgeDoctorResponse> {
    return this.callBridge<BridgeDoctorResponse>({ op: 'doctor' }, 15_000);
  }

  public async runAnalysis(options: {
    jdText: string;
    resumePath?: string;
    runId?: string;
    topN?: number;
  }): Promise<BridgeAnalysisResponse> {
    return this.callBridge<BridgeAnalysisResponse>(
      {
        op: 'analysis',
        jdText: options.jdText,
        resumePath: options.resumePath,
        runId: options.runId,
        topN: options.topN ?? 2,
      },
      engineConfig.analysisTimeoutMs
    );
  }

  public async runTailor(options: {
    jdText: string;
    runId: string;
    resumePath?: string;
    topN?: number;
    compile?: boolean;
    objectiveOverride?: string;
  }): Promise<BridgeTailorResponse> {
    return this.callBridge<BridgeTailorResponse>(
      {
        op: 'tailor',
        jdText: options.jdText,
        runId: options.runId,
        resumePath: options.resumePath,
        topN: options.topN ?? 2,
        compile: options.compile ?? true,
        objectiveOverride: options.objectiveOverride ?? '',
      },
      engineConfig.tailorTimeoutMs
    );
  }

  public async runCheck(resumePath?: string): Promise<BridgeCheckResponse> {
    return this.callBridge<BridgeCheckResponse>({ op: 'check', resumePath }, 20_000);
  }

  public async compileLatex(options: {
    runId: string;
    texSource: string;
  }): Promise<BridgeCompileResponse> {
    return this.callBridge<BridgeCompileResponse>(
      {
        op: 'compile_latex',
        runId: options.runId,
        texSource: options.texSource,
      },
      engineConfig.tailorTimeoutMs
    );
  }

  public async exportDocx(options: {
    runId: string;
    texSource: string;
  }): Promise<BridgeDocxResponse> {
    return this.callBridge<BridgeDocxResponse>(
      {
        op: 'export_docx',
        runId: options.runId,
        texSource: options.texSource,
      },
      30_000
    );
  }
}

export const engineService = new EngineService();
