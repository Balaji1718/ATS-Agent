declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: import('@supabase/supabase-js').User;
      token?: string;
    }
  }
}

export {};
