import { Body, Controller, Header, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser } from '../../shared/auth/auth.decorators';
import type { Principal } from '../../shared/auth/auth.types';
import { OttiService } from './otti.service';
@Controller('businesses/:businessId/otti')
export class OttiController {
  constructor(private readonly otti:OttiService){}
  @Post('propose')
  @Header('Cache-Control','no-store')
  @HttpCode(200)
  propose(@CurrentUser() user:Principal,@Param('businessId') business:string,@Body() input:unknown){return this.otti.propose(user,business,input);}
}
