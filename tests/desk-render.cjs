const {app, BrowserWindow}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const output=path.join(__dirname,'../tmp');
fs.mkdirSync(output,{recursive:true});
app.setPath('userData',path.join(output,'desk-check-profile'));
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1800,height:1400,webPreferences:{offscreen:true,backgroundThrottling:false}});
 const errors=[];
 win.webContents.on('console-message',event=>{if(event.level==='error' || event.level>=3) errors.push(event.message);});
 try{
  await win.loadFile(path.join(__dirname,'desk-render.html'));
  for(let i=0;i<100;i++){
   if(await win.webContents.executeJavaScript('window.ready === true')) break;
   await new Promise(r=>setTimeout(r,100));
  }
  if(!await win.webContents.executeJavaScript('window.ready === true')) throw Error('Preview timed out: '+errors.join('; '));
  const url=await win.webContents.executeJavaScript('document.getElementById("sheet").toDataURL()');
  fs.writeFileSync(path.join(output,'desk-preview.png'),Buffer.from(url.split(',')[1],'base64'));
  const failures=await win.webContents.executeJavaScript('window.failures');
  fs.writeFileSync(path.join(output,'desk-validation.json'),JSON.stringify({errors,failures},null,2));
  console.log(JSON.stringify({output:'tmp/desk-preview.png',errors,failures}));
  if(errors.length || failures.length) process.exitCode=1;
 }catch(e){console.error(e);process.exitCode=1;}finally{app.exit(process.exitCode || 0);}
});
