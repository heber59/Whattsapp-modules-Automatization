import { NotificationSenderService } from './notification-sender.service';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WhatsAppRuntimeService } from './whatsapp-runtime.service';
import { WhatsAppSenderService } from './whatsapp-sender.service';
import { missingMeta, missingTenantMeta } from './whatsapp.settings';
import { WhatsAppRepository } from './whatsapp.repository';
import { decryptAccessToken, type TenantChannel } from './tenant-credentials';

@Injectable()
export class WhatsAppWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhatsAppWorkerService.name);
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;
  private cursor: string | null = null;
  constructor(private readonly config: ConfigService, private readonly runtime: WhatsAppRuntimeService, private readonly sender: WhatsAppSenderService, private readonly notifications: NotificationSenderService,
    @Optional() private readonly repository?: WhatsAppRepository) {}

  private async runChannel(context?: TenantChannel): Promise<void> {
    await this.runtime.processOne(context);
    await this.sender.sendOne(context);
    await this.notifications.sendOne(context);
  }

  async runOnce(): Promise<void> {
    if (!missingMeta(this.config).length) {
      await this.runChannel().catch(() => this.logger.warn('Legacy pilot processing interrupted; durable work will be recovered'));
    }
    if (!this.repository || missingTenantMeta(this.config).length) return;
    const channels = await this.repository.tenantChannels(this.cursor);
    this.cursor = channels.length === 50 ? channels.at(-1)!.phone : null;
    const key = this.config.getOrThrow<string>('META_TENANT_ENCRYPTION_KEY');
    // Bounded parallelism, independently recovered tenants and keyset pagination.
    for (let i=0;i<channels.length;i+=5) {
      await Promise.all(channels.slice(i,i+5).map(async record => {
        try {
          if (record.phone === this.config.get<string>('META_PHONE_NUMBER_ID')) return;
          if (this.config.get('BILLING_ENFORCE')===true || this.config.get('BILLING_ENFORCE')==='true') {
            if (!await this.repository!.tenantEntitled(record.business)) return;
          }
          const accessToken = decryptAccessToken(key,record,record.encrypted);
          await this.runChannel({phone:record.phone,business:record.business,accessToken});
        } catch {
          this.logger.warn('Tenant WhatsApp processing interrupted; review encrypted credentials or recoverable work');
        }
      }));
    }
  }

  onModuleInit(): void {
    if (missingMeta(this.config).length && missingTenantMeta(this.config).length) { this.logger.log('WhatsApp worker disabled until server configuration is complete'); return; }
    this.timer = setInterval(() => {
      if (this.active) return;
      this.active = this.runOnce().catch(() => this.logger.warn('WhatsApp processing interrupted; durable work will be recovered'))
        .finally(() => { this.active = undefined; });
    },1000);
    this.logger.log('WhatsApp durable inbox and outbox worker ready');
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.active;
  }
}
