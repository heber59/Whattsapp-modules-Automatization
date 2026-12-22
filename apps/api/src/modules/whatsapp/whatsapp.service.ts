import { BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import type { Principal } from '../../shared/auth/auth.types';
import { BusinessesService } from '../businesses/businesses.service';
import { FlowsService } from '../flows/flows.service';
import { WhatsAppRepository } from './whatsapp.repository';
import { missingMeta, missingTenantMeta } from './whatsapp.settings';
import { MetaGateway } from './meta.gateway';
import { encryptAccessToken } from './tenant-credentials';

const flow = {flowId:z.uuid(),version:z.number().int().positive().max(2147483647)};
const setupSchema = z.union([
  z.object(flow).strict(),
  z.object({...flow,phoneNumberId:z.string().regex(/^[0-9]{5,30}$/),wabaId:z.string().regex(/^[0-9]{5,30}$/),accessToken:z.string().min(1).max(4096).regex(/^[^\s]+$/)}).strict(),
]);
@Injectable()
export class WhatsAppService {
  constructor(private readonly businesses: BusinessesService, private readonly flows: FlowsService,
    private readonly repository: WhatsAppRepository, private readonly config: ConfigService, private readonly meta: MetaGateway) {}

  private async access(user: Principal, business: string) {
    if (!z.uuid().safeParse(business).success) throw new BadRequestException('Invalid business identifier');
    return this.businesses.find(user,business);
  }

  async describe(user: Principal, business: string) {
    await this.access(user,business);
    if (this.config.get<string>('DB_ACCESS_MODE')==='authoring') return {channel:null,configuration:{ready:false,missing:['Live WhatsApp is disabled in local authoring mode'],pilotAllowed:false,tenantEnabled:false},webhookPath:'/webhooks/whatsapp'};
    const pilotAllowed = this.config.get<string>('META_BUSINESS_ID') === business;
    const missing = pilotAllowed ? missingMeta(this.config) : missingTenantMeta(this.config);
    const tenantEnabled = !pilotAllowed && missing.length === 0;
    const channel = await this.repository.channel(business);
    return {channel:channel ? {phoneNumberId:channel.phoneNumberId,flowId:channel.flowId,version:channel.version,wabaId:channel.wabaId,status:'configured'} : null,
      configuration:{ready:missing.length===0&&(pilotAllowed||tenantEnabled),missing,pilotAllowed,tenantEnabled},webhookPath:'/webhooks/whatsapp'};
  }

  async configure(user: Principal, business: string, input: unknown) {
    const membership = await this.access(user,business);
    if (this.config.get<string>('DB_ACCESS_MODE')==='authoring') throw new ServiceUnavailableException('Live WhatsApp is disabled in local authoring mode');
    if (membership.role === 'operator') throw new ForbiddenException('Only business owners and admins can configure WhatsApp');
    const parsed = setupSchema.safeParse(input);
    if (!parsed.success) throw new BadRequestException('Choose a published flow and valid connection details');
    const data = parsed.data;
    const pilotAllowed = this.config.get<string>('META_BUSINESS_ID') === business;
    if (pilotAllowed) {
      if (missingMeta(this.config).length) throw new ServiceUnavailableException('WhatsApp server configuration is pending');
      if ('phoneNumberId' in data) throw new BadRequestException('Legacy pilot uses server credentials');
      await this.flows.version(user,business,data.flowId,String(data.version));
      await this.repository.configure(business,this.config.getOrThrow<string>('META_PHONE_NUMBER_ID'),data.flowId,data.version);
    } else {
      if (missingTenantMeta(this.config).length) {
        if (!('phoneNumberId' in data)) throw new ForbiddenException('This business is not enabled for the pilot phone');
        throw new ServiceUnavailableException('Tenant WhatsApp server configuration is pending');
      }
      await this.flows.version(user,business,data.flowId,String(data.version));
      if ('phoneNumberId' in data) {
        if (data.phoneNumberId === this.config.get<string>('META_PHONE_NUMBER_ID')) throw new ForbiddenException('Phone unavailable');
        if (!await this.meta.verifyPhone(data.wabaId,data.phoneNumberId,data.accessToken)) throw new BadRequestException('Meta could not verify this phone and application access');
        const ciphertext = encryptAccessToken(this.config.getOrThrow<string>('META_TENANT_ENCRYPTION_KEY'),{business,phone:data.phoneNumberId,waba:data.wabaId},data.accessToken);
        await this.repository.configureTenant(business,data.phoneNumberId,data.wabaId,ciphertext,data.flowId,data.version);
      } else await this.repository.updateFlow(business,data.flowId,data.version);
    }
    return this.describe(user,business);
  }
}
