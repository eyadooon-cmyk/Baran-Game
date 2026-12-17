#!/usr/bin/env node
import fs from 'node:fs';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  console.error('Usage: node build-schema-inventory.mjs <schema.sql> <report.json>');
  process.exit(2);
}
const sql = fs.readFileSync(inputPath, 'utf8');
if (!sql.trim()) throw new Error('Schema dump is empty.');

function splitItems(body) {
  const out=[]; let start=0, depth=0, quote=null;
  for(let i=0;i<body.length;i++){
    const c=body[i], n=body[i+1];
    if(quote){
      if(c===quote && n===quote){i++;continue;}
      if(c===quote) quote=null;
      continue;
    }
    if(c==="'" || c==='"'){quote=c;continue;}
    if(c==='(') depth++;
    else if(c===')') depth--;
    else if(c===',' && depth===0){out.push(body.slice(start,i).trim());start=i+1;}
  }
  if(body.slice(start).trim()) out.push(body.slice(start).trim());
  return out;
}
function ident(s){return s?.replace(/^"|"$/g,'').replace(/""/g,'"') || null;}
function parseConstraint(item){
  const m=item.match(/^(?:CONSTRAINT\s+("[^"]+"|[\w$]+)\s+)?(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK|EXCLUDE)\b([\s\S]*)$/i);
  if(!m) return null;
  const ref=m[3].match(/\bREFERENCES\s+(?:(?:"([^"]+)"|([\w$]+))\.)?("[^"]+"|[\w$]+)/i);
  return {name:ident(m[1]),kind:m[2].toLowerCase().replace(/\s+/g,'_'),references:ref?((ref[1]||ref[2]||'public')+'.'+ident(ref[3])):undefined};
}
function parseColumns(body){
  const columns=[], constraints=[];
  for(const item of splitItems(body)){
    const constraint=parseConstraint(item);
    if(constraint){constraints.push(constraint);continue;}
    const c=item.match(/^"((?:[^"]|"")+)"/) || item.match(/^([A-Za-z_][\w$]*)\s+/);
    if(!c) continue;
    const raw=item.slice(c[0].length).trim();
    const stop=raw.search(/\s+(?=(?:DEFAULT\b|NOT\s+NULL\b|NULL\b|GENERATED\b|COLLATE\b|CONSTRAINT\b|PRIMARY\s+KEY\b|REFERENCES\b|CHECK\b|UNIQUE\b))/i);
    const type=(stop<0?raw:raw.slice(0,stop)).trim();
    const ref=raw.match(/\bREFERENCES\s+((?:"[^"]+"|[\w$]+)\.)?("[^"]+"|[\w$]+)/i);
    columns.push({
      name:ident(c[1]),
      type:type.replace(/\s+/g,' '),
      nullable:!(/\bNOT\s+NULL\b/i.test(raw)),
      has_default:/\bDEFAULT\b/i.test(raw),
      generated:/\bGENERATED\b/i.test(raw),
      references:ref?((ident(ref[1]?.replace(/\.$/,'')||'public'))+'.'+ident(ref[2])):undefined
    });
  }
  return {columns,constraints};
}
const tables=[];
const tablePattern=/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(?:"([^"]+)"|([\w$]+))\.)?(?:"([^"]+)"|([\w$]+))\s*\(([\s\S]*?)\n\s*\);/gi;
for(const m of sql.matchAll(tablePattern)){
  const parsed=parseColumns(m[5]);
  tables.push({schema:m[1]||m[2]||'public',name:m[3]||m[4],columns:parsed.columns,constraints:parsed.constraints});
}
if(!tables.length) throw new Error('No CREATE TABLE definitions recognized.');

const tableMap=new Map(tables.map(t=>[t.schema+'.'+t.name,t]));
const constraintRe=/ALTER\s+TABLE\s+(?:ONLY\s+)?(?:(?:"([^"]+)"|([\w$]+))\.)?("[^"]+"|[\w$]+)\s+ADD\s+CONSTRAINT\s+("[^"]+"|[\w$]+)\s+([\s\S]*?);/gi;
for(const m of sql.matchAll(constraintRe)){
  const schema=m[1]||m[2]||'public', name=ident(m[3]), constraintName=ident(m[4]), def=m[5].trim();
  const t=tableMap.get(schema+'.'+name); if(!t) continue;
  const kind=(def.match(/^(PRIMARY KEY|FOREIGN KEY|UNIQUE|CHECK|EXCLUDE)\b/i)||[])[1]?.toLowerCase().replace(/ /g,'_')||'other';
  const ref=def.match(/\bREFERENCES\s+(?:(?:"([^"]+)"|([\w$]+))\.)?("[^"]+"|[\w$]+)/i);
  t.constraints.push({name:constraintName,kind,references:ref?((ref[1]||ref[2]||'public')+'.'+ident(ref[3])):undefined});
}
const indexes=[];
for(const m of sql.matchAll(/CREATE\s+(UNIQUE\s+)?INDEX\s+(?:(?:"([^"]+)"|([\w$]+))\.)?("[^"]+"|[\w$]+)\s+ON\s+(?:(?:"([^"]+)"|([\w$]+))\.)?("[^"]+"|[\w$]+)/gi)){
  indexes.push({schema:m[5]||m[6]||'public',table:ident(m[7]),name:ident(m[4]),unique:!!m[1]});
}
const policies=[];
for(const m of sql.matchAll(/CREATE\s+POLICY\s+("[^"]+"|[\w$]+)\s+ON\s+(?:(?:"([^"]+)"|([\w$]+))\.)?("[^"]+"|[\w$]+)(?:\s+AS\s+\w+)?(?:\s+FOR\s+(\w+))?/gi)){
  policies.push({name:ident(m[1]),schema:m[2]||m[3]||'public',table:ident(m[4]),command:(m[5]||'ALL').toUpperCase()});
}
const triggers=[];
for(const m of sql.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+("[^"]+"|[\w$]+)([\s\S]*?);/gi)){
  const target=m[2].match(/\bON\s+(?:(?:"([^"]+)"|([\w$]+))\.)?("[^"]+"|[\w$]+)/i);
  if(target) triggers.push({name:ident(m[1]),schema:target[1]||target[2]||'public',table:ident(target[3])});
}
const sequences=[];
for(const m of sql.matchAll(/CREATE\s+SEQUENCE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(?:"([^"]+)"|([\w$]+))\.)?("[^"]+"|[\w$]+)/gi)){
  sequences.push({schema:m[1]||m[2]||'public',name:ident(m[3])});
}
function matchingParenEnd(source, openIndex){
  let depth=0, quote=null, dollarTag=null, lineComment=false, blockDepth=0;
  for(let i=openIndex;i<source.length;i++){
    const ch=source[i], next=source[i+1];
    if(lineComment){if(ch==='\n') lineComment=false;continue;}
    if(blockDepth){if(ch==='/'&&next==='*'){blockDepth++;i++;}else if(ch==='*'&&next==='/'){blockDepth--;i++;}continue;}
    if(dollarTag){if(source.startsWith(dollarTag,i)){i+=dollarTag.length-1;dollarTag=null;}continue;}
    if(quote){if(ch===quote&&next===quote){i++;continue;}if(ch===quote) quote=null;continue;}
    if(ch==='-'&&next==='-'){lineComment=true;i++;continue;}
    if(ch==='/'&&next==='*'){blockDepth=1;i++;continue;}
    if(ch==="'"||ch==='"'){quote=ch;continue;}
    if(ch==='
const schemaNames=new Set();
for(const m of sql.matchAll(/CREATE\s+SCHEMA\s+(?:IF\s+NOT\s+EXISTS\s+)?("[^"]+"|[\w$]+)/gi)) schemaNames.add(ident(m[1]));
for(const collection of [tables,indexes,policies,triggers,sequences,functions]) for(const item of collection) if(item.schema) schemaNames.add(item.schema);
const count=(p)=>[...sql.matchAll(p)].length;
const report={
  report_type:'sanitized_schema_structure',
  limitation:'Structural metadata only: table/column names and types, nullability, presence (not values) of defaults, generated flags, named constraints and referenced relations, index/policy/trigger/sequence/function signatures. Excludes table data, default expressions, check/policy expressions, function bodies, secret values, grants, ownership, and full DDL. Not a restore script.',
  schemas:[...schemaNames].sort(),
  table_count:tables.length,
  tables:tables.sort((a,b)=>(a.schema+'.'+a.name).localeCompare(b.schema+'.'+b.name)),
  indexes,policies,triggers,sequences,functions,
  ddl_counts:{
    create_tables:count(/^\s*CREATE\s+TABLE\b/gim),
    alter_tables:count(/^\s*ALTER\s+TABLE\b/gim),
    create_indexes:count(/^\s*CREATE\s+(?:UNIQUE\s+)?INDEX\b/gim),
    create_functions:count(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\b/gim),
    create_triggers:count(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\b/gim),
    create_policies:count(/^\s*CREATE\s+POLICY\b/gim),
    create_sequences:count(/^\s*CREATE\s+SEQUENCE\s+(?:IF\s+NOT\s+EXISTS\s+)?/gim)
  }
};
fs.writeFileSync(outputPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});
){const tag=source.slice(i).match(/^\$[A-Za-z_][\w]*\$|^\$\$/);if(tag){dollarTag=tag[0];i+=dollarTag.length-1;continue;}}
    if(ch==='(') depth++;
    else if(ch===')'){depth--;if(depth===0)return i;}
  }
  return -1;
}
const functions=[];
const functionStart=/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:(?:"([^"]+)"|([\w$]+))\.)?("[^"]+"|[\w$]+)\s*\(/gi;
for(const m of sql.matchAll(functionStart)){
  const openIndex=m.index+m[0].lastIndexOf('('), closeIndex=matchingParenEnd(sql,openIndex);
  if(closeIndex<0||! /^\s*RETURNS\b/i.test(sql.slice(closeIndex+1))) continue;
  const args=sql.slice(openIndex+1,closeIndex).trim();
  functions.push({schema:m[1]||m[2]||'public',name:ident(m[3]),argument_count:args?splitItems(args).length:0});
}
const count=(p)=>[...sql.matchAll(p)].length;
const report={
  report_type:'sanitized_schema_structure',
  limitation:'Structural metadata only: table/column names and types, nullability, presence (not values) of defaults, generated flags, named constraints and referenced relations, index/policy/trigger/sequence/function signatures. Excludes table data, default expressions, check/policy expressions, function bodies, secret values, grants, ownership, and full DDL. Not a restore script.',
  schemas:[...new Set(tables.map(t=>t.schema))].sort(),
  table_count:tables.length,
  tables:tables.sort((a,b)=>(a.schema+'.'+a.name).localeCompare(b.schema+'.'+b.name)),
  indexes,policies,triggers,sequences,functions,
  ddl_counts:{
    create_tables:count(/^\s*CREATE\s+TABLE\b/gim),
    alter_tables:count(/^\s*ALTER\s+TABLE\b/gim),
    create_indexes:count(/^\s*CREATE\s+(?:UNIQUE\s+)?INDEX\b/gim),
    create_functions:count(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\b/gim),
    create_triggers:count(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\b/gim),
    create_policies:count(/^\s*CREATE\s+POLICY\b/gim),
    create_sequences:count(/^\s*CREATE\s+SEQUENCE\s+(?:IF\s+NOT\s+EXISTS\s+)?/gim)
  }
};
fs.writeFileSync(outputPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});
