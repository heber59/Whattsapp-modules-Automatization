import { BusinessesModule } from '../businesses/businesses.module';
import { BillingController, BillingWebhookController } from './billing/billing.controller';
import { BillingService } from './billing/billing.service';
import { BillingRepository } from './billing/billing.repository';
import { MercadoPagoGateway } from './billing/mercado-pago.gateway';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module';
import { AccessModule } from '../../shared/auth/access.module';
import { CommercialController } from './commercial.controller';
import { CommercialRepository } from './commercial.repository';
import { CommercialService } from './commercial.service';

@Module({ imports: [DatabaseModule, AccessModule, BusinessesModule], controllers: [CommercialController, BillingController, BillingWebhookController], providers: [CommercialRepository, CommercialService, BillingService, BillingRepository, MercadoPagoGateway] })
export class CommercialModule {}
