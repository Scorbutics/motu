// The classes Xcode generates for an .intentdefinition (SiriKit's custom intents, a widget's configuration):
// its enumerations, its object types, and its intents with their parameters, for Swift. Nothing handles an
// intent on Linux: no handling protocol, no response.
import { readFileSync } from 'node:fs';

/** An XML property list as objects, arrays, strings, numbers and booleans. */
export function plist(text) {
  const tokens = [...text.matchAll(/<(\/?)(\w+)[^>]*?(\/?)>([^<]*)/g)].filter((t) => t[2] !== 'plist'); let i = 0;
  const plain = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const value = () => {
    const [, , tag, empty, body] = tokens[i++];
    if (tag === 'true' || tag === 'false') return tag === 'true';
    if (tag === 'dict') { const o = {}; if (empty) return o; while (!tokens[i][1]) { const key = value(); o[key] = value(); } i++; return o; }
    if (tag === 'array') { const a = []; if (empty) return a; while (!tokens[i][1]) a.push(value()); i++; return a; }
    if (!empty) i++;
    return tag === 'integer' || tag === 'real' ? Number(body) : plain(body);
  };
  return value();
}

const types = { String: 'String', Integer: 'NSNumber', Boolean: 'NSNumber', Decimal: 'NSNumber', Date: 'Date', DateComponents: 'DateComponents', URL: 'URL', Object: 'INObject', SpeakableString: 'INSpeakableString', Person: 'INPerson', File: 'INFile', Currency: 'INCurrencyAmount', Location: 'CLPlacemark', TimeInterval: 'NSNumber' };
const named = (s) => (/^(default|in|is|as|for|if|case|class|import|return|switch|where|repeat|public|private|internal|self|super|true|false|nil|var|let|func|enum|struct|init|protocol|extension|static|operator|break|continue|do|else|while|guard|defer|throw|try|catch)$/.test(s) ? `\`${s}\`` : s);

/** The Swift Xcode writes for the definition at `file`. */
export function intentClasses(file) {
  const d = plist(readFileSync(file, 'utf8').replace(/^[\s\S]*?<plist[^>]*>/, ''));
  let out = 'import Foundation\nimport Intents\n';
  for (const e of d.INEnums ?? []) out += `\npublic enum ${e.INEnumName}: Int, Sendable {\n${e.INEnumValues.map((v) => `    case ${named(v.INEnumValueName)} = ${v.INEnumValueIndex ?? 0}`).join('\n')}\n}\n`;
  const property = (name, type, many) => `    public var ${named(name)}: ${many ? `[${type}]` : type}?`;
  for (const t of d.INTypes ?? []) out += `\npublic class ${t.INTypeName}: INObject, @unchecked Sendable {\n${(t.INTypeProperties ?? []).filter((p) => !p.INTypePropertyDefault).map((p) => property(p.INTypePropertyName, p.INTypePropertyObjectType ?? types[p.INTypePropertyType] ?? 'NSObject', p.INTypePropertySupportsMultipleValues)).join('\n')}\n}\n`;
  for (const n of d.INIntents ?? []) {
    out += `\npublic class ${n.INIntentClassPrefix ?? ''}${n.INIntentClassName ?? `${n.INIntentName}Intent`}: INIntent, @unchecked Sendable {\n`;
    for (const p of n.INIntentParameters ?? []) {
      const first = p.INIntentParameterMetadata?.INIntentParameterMetadataDefaultValue;
      // An enumeration is never nil: its default, else its unknown.
      out += p.INIntentParameterEnumType && !p.INIntentParameterSupportsMultipleValues
        ? `    public var ${named(p.INIntentParameterName)}: ${p.INIntentParameterEnumType} = .${first ?? 'unknown'}\n`
        : `${property(p.INIntentParameterName, p.INIntentParameterEnumType ?? p.INIntentParameterObjectType ?? types[p.INIntentParameterType] ?? 'NSObject', p.INIntentParameterSupportsMultipleValues)}\n`;
    }
    out += '}\n';
  }
  return out;
}
