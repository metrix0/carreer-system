import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { sendSignInEmail } from './handler.js';

Deno.serve(request => sendSignInEmail(request, Deno.env, createClient, fetch));
