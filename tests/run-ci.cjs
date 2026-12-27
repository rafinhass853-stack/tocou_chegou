const {spawnSync}=require('node:child_process');
for(const file of ['tests/rules.test.mjs','functions/integration.test.cjs']){
  const r=spawnSync(process.execPath,['--test','--test-reporter=spec',file],{encoding:'utf8',maxBuffer:64*1024*1024});
  process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');
  if(r.status!==0){
    const lines=((r.stdout||'')+(r.stderr||'')).split('\n').filter(l=>/✖|Error|Assertion|actual|expected|code:/.test(l)).slice(0,25);
    for(const l of lines)console.log('::error::'+file+' '+l.trim().slice(0,300));
    process.exit(r.status||1);
  }
}
