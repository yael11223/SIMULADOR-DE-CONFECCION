const {failure}=require('../validators/input');
function parse(text){
 if(typeof text!=='string'||!text.trim())throw failure('Selecciona un archivo CSV con contenido.');
 if(Buffer.byteLength(text,'utf8')>2*1024*1024)throw failure('El CSV excede 2 MB. Divide el archivo antes de validarlo.');
 text=text.replace(/^\uFEFF/,'');let quoted=false,counts={',':0,';':0,'\t':0};
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){i++;continue;}quoted=!quoted;}else if(!quoted){if(c==='\r'||c==='\n')break;if(Object.hasOwn(counts,c))counts[c]++;}}
 const delimiter=Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0];
 const records=[];let row=[],cell='',inQuote=false,closed=false,started=false,line=1,startLine=1;
 const field=()=>{row.push(cell);cell='';closed=false;started=false;};
 const record=()=>{field();if(row.some(value=>value.trim()!==''))records.push({line:startLine,values:row});row=[];};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(inQuote){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{inQuote=false;closed=true;}}else{cell+=c;if(c==='\n')line++;}continue;}
  if(c==='"'){if(started||closed||cell.length)throw failure('Comillas inválidas cerca de la línea '+line+'.');inQuote=true;started=true;}
  else if(c===delimiter)field();
  else if(c==='\n'||c==='\r'){record();if(c==='\r'&&text[i+1]==='\n')i++;line++;startLine=line;}
  else{if(closed){if(c===' '||c==='\t')continue;throw failure('Texto después de una comilla de cierre en la línea '+line+'.');}cell+=c;started=true;}
 }
 if(inQuote)throw failure('El CSV contiene una celda entre comillas sin cerrar.');
 if(cell.length||row.length||closed)record();
 const header=records.shift();if(!header)throw failure('El CSV no tiene encabezados.');
 const headers=header.values.map(value=>value.trim());if(headers.some(value=>!value)||new Set(headers).size!==headers.length)throw failure('Los encabezados deben ser únicos y no estar vacíos.');
 return{headers,delimiter,rows:records.map(row=>({...row,error:row.values.length!==headers.length?'La cantidad de columnas no coincide con el encabezado.':null}))};
}
module.exports={parse};
