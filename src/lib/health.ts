export function health(mode=process.env.APP_MODE){
  const safeMode = mode==='live'||mode==='demo' ? mode : 'unconfigured';
  return {data:{status:'ok', service:'eeon', mode:safeMode}};
}
