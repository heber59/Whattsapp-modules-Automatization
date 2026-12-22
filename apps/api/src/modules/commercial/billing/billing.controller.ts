import { Body, Controller, Get, Header, Headers, HttpCode, Param, Post, Query, UnauthorizedException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CurrentUser, Public } from '../../../shared/auth/auth.decorators';
import type { Principal } from '../../../shared/auth/auth.types';
import { BillingService } from './billing.service';
import { notice, validSignature } from './billing.rules';

@Controller('businesses/:businessId/billing')
export class BillingController {
  constructor(private readonly billing:BillingService) {}
  @Get()
  @Header('Cache-Control','no-store')
  status(@Param('businessId') business:string,@CurrentUser() user:Principal) { return this.billing.status(user,business); }
  @Post('checkout')
  @Header('Cache-Control','no-store')
  checkout(@Param('businessId') business:string,@CurrentUser() user:Principal,@Body() body:unknown) { return this.billing.subscribe(user,business,body); }
  @Post('cancel')
  @Header('Cache-Control','no-store')
  cancel(@Param('businessId') business:string,@CurrentUser() user:Principal) { return this.billing.cancel(user,business); }
  @Post('refresh')
  @Header('Cache-Control','no-store')
  refresh(@Param('businessId') business:string,@CurrentUser() user:Principal) { return this.billing.reconcile(user,business); }
}

@Controller('webhooks/mercadopago')
export class BillingWebhookController {
  constructor(private readonly billing:BillingService,private readonly config:ConfigService) {}
  @Public()
  @Post()
  @HttpCode(200)
  async receive(@Headers('x-signature') signature:string|undefined,@Headers('x-request-id') requestId:string|undefined,
    @Query('data.id') dataId:string|undefined,@Body() body:unknown) {
    const secret=this.config.get<string>('BILLING_MP_WEBHOOK_SECRET');
    if (this.config.get<string>('BILLING_PROVIDER')!=='mercadopago' || !secret) throw new ServiceUnavailableException('Billing unavailable');
    if (!validSignature(secret,signature,requestId,dataId)) throw new UnauthorizedException('Invalid notification signature');
    const parsed=notice.safeParse(body);
    if (!parsed.success || parsed.data.data.id!==dataId) throw new UnauthorizedException('Invalid notification resource');
    const {type,data} = parsed.data;
    if(type==='subscription_preapproval') await this.billing.subscriptionNotice(data.id);
    else if(type==='subscription_authorized_payment') await this.billing.chargeNotice(data.id);
    else await this.billing.paymentNotice(data.id);
    return {received:true};
  }
}
