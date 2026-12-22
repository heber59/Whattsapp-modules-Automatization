import type { NextRequest } from 'next/server';
import { billing,reply } from '@/server/api-session';
export const POST = async (request:NextRequest,{params}:{params:Promise<{id:string;action:string}>}) => {
  const {id,action}=await params;
  if(action!=='checkout' && action!=='cancel' && action!=='refresh') return reply({message:'Invalid billing action'},400);
  return billing(request,id,action,'POST');
};
