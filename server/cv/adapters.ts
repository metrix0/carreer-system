import { createClient } from '@supabase/supabase-js';
import type { Dependencies, Reader } from './api';
import { Failure } from './profile';
import {cvProfiles,cvGenerationProfile} from '../../app/cv/knowledge';

export function authenticateOwner(url: string, publishableKey: string, version: 1 | 2): Dependencies['authenticate'] {
  return async (token): Promise<Reader> => {
    const client = createClient(url, publishableKey, {
      auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: false },
      global: { headers: { Authorization: 'Bearer ' + token } },
    });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user?.email_confirmed_at) throw new Failure(401, 'sign_in_required');
    return {
      owner: data.user.id,
      async getJob(id) {
        // Owner RLS is evaluated with the caller's verified token. No service-role fallback.
        const result = await client.from('applications')
          .select('id,updated_at,company,position,requirements,importance,description:source_data->description')
          .eq('id', id).maybeSingle();
        if (result.error) throw new Failure(503, 'job_unavailable');
        return result.data;
      },
      async getProfile(locale) {
        const result = version === 1 ? await client.rpc('get_cv_source') :
          await client.rpc('get_cv_profile_v2', { p_locale: locale });
        if (result.error?.code === '42501') throw new Failure(403, 'owner_required');
        if (result.error || !result.data) throw new Failure(503, 'profile_unavailable');
        if(version===1){
          try{return cvGenerationProfile(cvProfiles(result.data));}catch{throw new Failure(503,'profile_unavailable');}
        }
        if(result.data.version!==version)throw new Failure(503,'profile_unavailable');
        return result.data;
      },
      async getEditor() {
        const result = await client.rpc(version===1?'get_cv_source':'get_cv_editor');
        if (result.error?.code === '42501') throw new Failure(403, 'owner_required');
        if (result.error || !result.data) throw new Failure(503, 'builder_unavailable');
        return result.data;
      },
    };
  };
}
