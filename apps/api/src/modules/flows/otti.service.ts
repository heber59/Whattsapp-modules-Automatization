import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Principal } from '../../shared/auth/auth.types';
import { BusinessesService } from '../businesses/businesses.service';
import { OttiModel } from './otti-model';
import { fallbackDraft, ottiInput, validateProposal } from './otti-draft';
import { retrieveRules } from './otti-knowledge';

@Injectable()
export class OttiService {
  constructor(private readonly businesses:BusinessesService,private readonly model:OttiModel){}
  async propose(user:Principal,business:string,input:unknown){
    if(!z.uuid().safeParse(business).success)throw new BadRequestException('Invalid business');
    const membership=await this.businesses.find(user,business);
    if(membership.role==='operator')throw new ForbiddenException('Only business owners and admins can generate flow drafts');
    const parsed=ottiInput.safeParse(input);
    if(!parsed.success)throw new BadRequestException('Provide a prompt of 3–3000 characters and optional clarification');
    const request=parsed.data;
    const prompt=request.prompt+'\n'+(request.answer??'');
    const rules=retrieveRules(prompt);
    const references=rules.map(({id,source})=>({id,source}));
    const local=()=>{
      try{return fallbackDraft(request);}catch{return {kind:'clarification' as const,message:request.language==='es'?'No pude validar un borrador seguro.':'I could not validate a safe draft.',questions:[request.language==='es'?'¿Puedes especificar el objetivo, los datos que deseas pedir y la respuesta final sin información personal?':'Can you specify the goal, requested fields and final response without personal information?']};}
    };
    if(this.model.mode()!=='rules'){
      try{
        const proposal=validateProposal(await this.model.propose(request,rules),prompt);
        return {...proposal,source:'llm',references,requiresReview:true};
      }catch{
        // Never expose provider messages, tokens or arbitrary model output.
        return {...local(),source:'rules',references,requiresReview:true,fallbackReason:'model_unavailable_or_invalid'};
      }
    }
    return {...local(),source:'rules',references,requiresReview:true};
  }
}
