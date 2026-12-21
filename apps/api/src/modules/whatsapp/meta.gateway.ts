import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

export type SendResult = { state: 'sent'; id: string } | { state: 'retry' | 'failed' | 'manual_review' };

@Injectable()
export class MetaGateway {
  constructor(private readonly config: ConfigService) {}

  send(phone: string, recipient: string, text: string, media?: { type: 'document' | 'image'; url: string; filename?: string; caption: string } | null, accessToken?: string): Promise<SendResult> {
    return this.request(phone,recipient,media ? { type: media.type, [media.type]: { link: media.url,caption:media.caption || undefined,...(media.type === 'document' && media.filename ? { filename:media.filename } : {}) } } : { type:'text',text:{preview_url:false,body:text} }, accessToken);
  }

  sendTemplate(phone: string, recipient: string, name: string, language: string, text: string, accessToken?: string): Promise<SendResult> {
    if (!/^\+[1-9][0-9]{6,14}$/.test(recipient) || !/^[a-z0-9_]{1,512}$/.test(name) || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language) || !text.trim() || text.length > 1024) return Promise.resolve({state:'failed'});
    return this.request(phone,recipient.slice(1),{ type:'template',template:{name,language:{code:language},components:[{type:'body',parameters:[{type:'text',text}]}]} }, accessToken);
  }

  async verifyPhone(waba: string, phone: string, token: string): Promise<boolean> {
    if (![waba,phone].every(id => /^[0-9]{5,30}$/.test(id))) return false;
    const origin = this.config.getOrThrow<string>('META_GRAPH_ORIGIN');
    const version = this.config.getOrThrow<string>('META_GRAPH_VERSION');
    const signal = AbortSignal.timeout(7000);
    // A token issued by another app cannot use this application's webhook.
    try {
      const appId = this.config.getOrThrow<string>('META_APP_ID');
      const debug = new URL(origin+'/'+version+'/debug_token');
      debug.searchParams.set('input_token',token);
      const response = await fetch(debug, {
        headers:{Authorization:'Bearer '+appId+'|'+this.config.getOrThrow<string>('META_APP_SECRET')},
        redirect:'error',signal,
      });
      if (!response.ok) return false;
      const parsed = z.object({data:z.object({app_id:z.string(),is_valid:z.boolean(),scopes:z.array(z.string())})}).safeParse(await response.json());
      if (!parsed.success || parsed.data.data.app_id !== appId || !parsed.data.data.is_valid ||
        !['whatsapp_business_management','whatsapp_business_messaging'].every(scope => parsed.data.data.scopes.includes(scope))) return false;
    } catch { return false; }
    // Follow only validated cursor values, never arbitrary provider paging URLs.
    let after: string | undefined;
    for (let page = 0; page < 10; page++) {
      const url = new URL(origin+'/'+version+'/'+waba+'/phone_numbers');
      url.searchParams.set('fields','id'); url.searchParams.set('limit','100');
      if (after) url.searchParams.set('after',after);
      try {
        const response = await fetch(url, {headers:{Authorization:'Bearer '+token},redirect:'error',signal});
        if (!response.ok) return false;
        const parsed = z.object({data:z.array(z.object({id:z.string()})).max(100),paging:z.object({next:z.string().optional(),cursors:z.object({after:z.string().max(1024).optional()}).optional()}).optional()}).safeParse(await response.json());
        if (!parsed.success) return false;
        if (parsed.data.data.some(item => item.id === phone)) return true;
        const next = parsed.data.paging?.cursors?.after;
        if (!parsed.data.paging?.next || !next || next === after) return false;
        after = next;
      } catch { return false; }
    }
    return false;
  }

  private async request(phone: string, recipient: string, message: Record<string,unknown>, accessToken?: string): Promise<SendResult> {
    // Unknown provider acceptance must never cause an automatic duplicate.
    try {
      const response = await fetch(this.config.getOrThrow<string>('META_GRAPH_ORIGIN')+'/'+this.config.getOrThrow<string>('META_GRAPH_VERSION')+'/'+phone+'/messages', {
        method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
        headers:{Authorization:'Bearer '+(accessToken ?? this.config.getOrThrow<string>('META_ACCESS_TOKEN')),'Content-Type':'application/json'},
        body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to:recipient,...message}),
      });
      if (response.status === 429) return {state:'retry'};
      if (response.status >= 500) return {state:'manual_review'};
      if (!response.ok) return {state:'failed'};
      const parsed = z.object({messages:z.array(z.object({id:z.string().min(1).max(255)})).min(1)}).safeParse(await response.json());
      return parsed.success ? {state:'sent',id:parsed.data.messages[0]!.id} : {state:'manual_review'};
    } catch { return {state:'manual_review'}; }
  }
}
