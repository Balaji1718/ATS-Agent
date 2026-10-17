-- ==============================================================================
-- Non-Destructive Supabase Migration: Evidence Library & User Provider Settings
-- ==============================================================================
-- Run this in your Supabase SQL Editor (Dashboard -> SQL Editor -> New Query)
-- These tables enable multi-user evidence persistence and encrypted AI provider settings.

-- 1. Evidence Library Table
CREATE TABLE IF NOT EXISTS public.evidence_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('project', 'skill', 'experience', 'certification', 'accomplishment')),
    description TEXT NOT NULL,
    skills TEXT[] DEFAULT '{}'::TEXT[],
    metrics TEXT[] DEFAULT '{}'::TEXT[],
    source_filename TEXT,
    storage_key TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable Row Level Security (RLS)
ALTER TABLE public.evidence_items ENABLE ROW LEVEL SECURITY;

-- Idempotent RLS Policy: Users can only manage their own evidence items
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'evidence_items'
          AND policyname = 'Users can manage own evidence items'
    ) THEN
        CREATE POLICY "Users can manage own evidence items"
            ON public.evidence_items
            FOR ALL
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_evidence_items_user_id ON public.evidence_items(user_id);
CREATE INDEX IF NOT EXISTS idx_evidence_items_category ON public.evidence_items(category);

-- 2. User Provider Settings Table (for server-side encrypted credentials)
CREATE TABLE IF NOT EXISTS public.user_provider_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    preferred_provider TEXT DEFAULT 'groq',
    fallback_order TEXT[] DEFAULT ARRAY['groq', 'nvidia', 'openrouter', 'cohere', 'sambanova']::TEXT[],
    settings_json JSONB DEFAULT '{}'::JSONB,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE public.user_provider_settings ENABLE ROW LEVEL SECURITY;

-- Idempotent RLS Policy: Users can only manage their own provider settings
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'user_provider_settings'
          AND policyname = 'Users can manage own provider settings'
    ) THEN
        CREATE POLICY "Users can manage own provider settings"
            ON public.user_provider_settings
            FOR ALL
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;
END $$;

-- 3. Storage Policy Reference for 'ats-user-files' bucket:
-- Ensure bucket exists and is private:
-- INSERT INTO storage.buckets (id, name, public) VALUES ('ats-user-files', 'ats-user-files', false) ON CONFLICT DO NOTHING;
-- Policy ensuring users can only read and write files within their own folder: (storage.foldername(name))[1] = auth.uid()::text

