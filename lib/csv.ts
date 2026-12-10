export function parseCsv(text:string):string[][]{
 const source=text.replace(/^\uFEFF/,'');
 const rows:string[][]=[];let row:string[]=[],field='',quoted=false;
 for(let i=0;i<source.length;i++){
  const char=source[i];
  if(quoted){
   if(char==='"'&&source[i+1]==='"'){field+='"';i++;}
   else if(char==='"')quoted=false;
   else field+=char;
  }else if(char==='"'&&field==='')quoted=true;
  else if(char===','){row.push(field);field='';}
  else if(char==='\n'||char==='\r'){
   if(char==='\r'&&source[i+1]==='\n')i++;
   row.push(field);field='';
   if(row.some(cell=>cell.trim()!==''))rows.push(row);
   row=[];
  }else field+=char;
 }
 row.push(field);
 if(row.some(cell=>cell.trim()!==''))rows.push(row);
 return rows;
}
function escapeCell(value:unknown){
 const text=String(value??'');
 return /[",\n\r]/.test(text)?'"'+text.replaceAll('"','""')+'"':text;
}
export function toCsv(rows:unknown[][]):string{
 return rows.map(row=>row.map(escapeCell).join(',')).join('\r\n')+'\r\n';
}
