import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { Navbar } from '../src/components/Navbar';
import { WorkspacePage } from '../src/pages/WorkspacePage';
import { DiagnosticsPage } from '../src/pages/DiagnosticsPage';
import type { SystemStatus, ResumeProfile } from '../src/lib/api';

const mockSystemStatus: SystemStatus = {
  server: { port: 8787, host: '127.0.0.1', logLevel: 'info' },
  engine: {
    python: '3.12.10',
    projectRoot: 'D:\\ats-resume-agent',
    weightsSum: 100,
    dimensions: 9,
    skillTaxonomyEntries: 158,
    evidenceProjects: ['findback', 'airquality_analytics'],
    masterResume: 'D:\\ats-resume-agent\\templates\\master_resume.tex',
    masterResumeExists: true,
    pdflatex: 'C:\\miktex\\pdflatex.EXE',
    pdflatexFound: true,
    outputDir: 'D:\\ats-resume-agent\\output',
    gates: { required_skills_floor: 55, missing_required_cap: 58 },
  },
  ai: {
    enabledByDefault: false,
    primary: 'groq',
    fallbackOrder: ['groq', 'nvidia'],
    providers: [
      {
        id: 'groq',
        label: 'Groq',
        configured: true,
        keyMasked: 'set (56 chars)',
        model: 'openai/gpt-oss-20b',
        models: ['openai/gpt-oss-20b'],
        docsUrl: 'https://groq.com',
      },
    ],
  },
  extraction: {
    enabled: true,
    jinaConfigured: true,
    jinaEndpoint: 'https://r.jina.ai/',
  },
};

const mockResumeProfile: ResumeProfile = {
  masterResume: 'D:\\ats-resume-agent\\templates\\master_resume.tex',
  masterResumeExists: true,
  pdflatexFound: true,
  evidenceProjects: ['findback', 'airquality_analytics'],
  skillsCount: 158,
  resumeScore: 84.5,
  sections: ['Education', 'Experience', 'Projects', 'Skills'],
  skillsByCategory: { Languages: ['Python', 'TypeScript'] },
  issues: [],
};

describe('Frontend Component Tests', () => {
  it('renders Navbar with status pill and navigation tabs', () => {
    const setActiveTab = vi.fn();
    const setIsDarkMode = vi.fn();

    render(
      <Navbar
        activeTab="workspace"
        setActiveTab={setActiveTab}
        systemStatus={mockSystemStatus}
        hasResults={false}
        isDarkMode={false}
        setIsDarkMode={setIsDarkMode}
        onOpenAuth={() => {}}
        onSignOut={() => {}}
      />
    );

    expect(screen.getByText('ATS Resume Agent')).toBeInTheDocument();
    expect(screen.getByText('Local-First')).toBeInTheDocument();
    expect(screen.getByText('Python 3.12')).toBeInTheDocument();
    expect(screen.getByText('LaTeX')).toBeInTheDocument();
  });

  it('renders Workspace page with character counter, resume selector, and unified job input', () => {
    const onAnalysisComplete = vi.fn();

    render(
      <WorkspacePage
        systemStatus={mockSystemStatus}
        resumeProfile={mockResumeProfile}
        onAnalysisComplete={onAnalysisComplete}
      />
    );

    // Target Resume card
    expect(screen.getByText('Target Resume:')).toBeInTheDocument();
    expect(screen.getByText('+ Upload Resume')).toBeInTheDocument();

    // Unified Job Description section
    expect(screen.getByText('Target Job Description')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Import from URL:/i)).toBeInTheDocument();

    const textarea = screen.getByPlaceholderText(/Paste or edit the job description/i);
    fireEvent.change(textarea, { target: { value: 'Senior Software Engineer with Python and AWS experience' } });

    expect(screen.getByText(/characters/i)).toBeInTheDocument();
  });

  it('renders Diagnostics page with engine verification details', () => {
    render(<DiagnosticsPage systemStatus={mockSystemStatus} />);

    expect(screen.getByText('All Systems Operational')).toBeInTheDocument();
    expect(screen.getByText('3.12.10')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('9 dimensions')).toBeInTheDocument();
  });
});
