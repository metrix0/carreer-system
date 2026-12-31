// Only extract the single-use token. Never navigate to a pasted URL or use
// its redirect target, and never accept password recovery or invitation links.
export function emailSignIn(value:string,email:string,projectUrl:string){
  const input=value.trim();
  const digits=input.replace(/[\s-]/g,'');
  if(/^\d{6,10}$/.test(digits))return {type:'email' as const,email,token:digits};
  if(!URL.canParse(input))return null;
  const link=new URL(input);
  if(link.protocol!=='https:'||link.origin!==new URL(projectUrl).origin||
     link.pathname!=='/auth/v1/verify'||link.username||link.password||link.hash)return null;
  const tokens=link.searchParams.getAll('token');
  const types=link.searchParams.getAll('type');
  if(types.length!==1||types[0]!=='magiclink'||tokens.length!==1||!/^[a-zA-Z0-9_-]{32,128}$/.test(tokens[0]))return null;
  return {type:'magiclink' as const,token_hash:tokens[0]};
}
