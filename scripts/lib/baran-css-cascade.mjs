import postcss from "postcss";

const HIGH_RISK_SELECTOR = /#admin|admin-subpanel|button|input|select|textarea|\\[role\\s*=\\s*["']?button/i;
const HIGH_RISK_PROPERTY = /^(?:height|min-height|max-height|width|min-width|max-width|padding|padding-[a-z-]+|margin|margin-[a-z-]+|display|position|overflow|overflow-[xy]|transform|font-size|line-height|gap|grid-template-columns|flex|z-index)$/i;

function contextFor(node) {
  const contexts = [];
  let parent = node.parent;
  while (parent) {
    if (parent.type === "atrule") {
      const params = String(parent.params || "").trim();
      contexts.unshift("@" + parent.name.toLowerCase() + (params ? " " + params : ""));
    }
    parent = parent.parent;
  }
  return contexts.join(" > ") || "root";
}

export function analyzeCssSources(sources) {
  const declarations = [];
  const parseErrors = [];

  for (const source of sources) {
    try {
      const root = postcss.parse(source.content, { from: source.path });
      root.walkRules(rule => {
        for (const node of rule.nodes || []) {
          if (node.type !== "decl") continue;
          declarations.push({
            selector: String(rule.selector || "").trim(),
            property: String(node.prop || "").toLowerCase(),
            value: String(node.value || "").trim(),
            important: Boolean(node.important),
            context: contextFor(rule),
            file: source.path,
            line: node.source?.start?.line || rule.source?.start?.line || null
          });
        }
      });
    } catch (error) {
      parseErrors.push({
        file: source.path,
        line: error.line || null,
        column: error.column || null,
        message: String(error.reason || error.message || error).slice(0, 300)
      });
    }
  }

  const byContext = new Map();
  const bySelectorProperty = new Map();
  const add = (map, key, declaration) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(declaration);
  };

  for (const declaration of declarations) {
    const selectorKey = declaration.selector + "\\u0000" + declaration.property;
    const contextKey = selectorKey + "\\u0000" + declaration.context;
    add(bySelectorProperty, selectorKey, declaration);
    add(byContext, contextKey, declaration);
  }

  const sameContextConflicts = [];
  const duplicateDeclarations = [];
  for (const [key, items] of byContext) {
    const values = [...new Set(items.map(item => item.value + (item.important ? " !important" : "")))];
    if (values.length > 1) {
      const first = items[0];
      sameContextConflicts.push({
        selector: first.selector,
        property: first.property,
        context: first.context,
        values,
        occurrences: items.map(({ file, line, value, important }) => ({ file, line, value, important }))
      });
    } else if (items.length > 1) {
      const first = items[0];
      duplicateDeclarations.push({
        selector: first.selector,
        property: first.property,
        value: first.value,
        important: first.important,
        context: first.context,
        occurrences: items.map(({ file, line }) => ({ file, line }))
      });
    }
  }

  const crossContextOverrides = [];
  for (const items of bySelectorProperty.values()) {
    const contexts = [...new Set(items.map(item => item.context))];
    const values = [...new Set(items.map(item => item.value + (item.important ? " !important" : "")))];
    if (contexts.length > 1 && values.length > 1) {
      const first = items[0];
      crossContextOverrides.push({
        selector: first.selector,
        property: first.property,
        contexts,
        values,
        occurrences: items.map(({ file, line, value, important, context }) => ({ file, line, value, important, context }))
      });
    }
  }

  const highRiskConflicts = sameContextConflicts.filter(item =>
    HIGH_RISK_SELECTOR.test(item.selector) || HIGH_RISK_PROPERTY.test(item.property)
  );
  const importantDeclarations = declarations.filter(item => item.important).length;

  return {
    summary: {
      sourceCount: sources.length,
      declarationCount: declarations.length,
      parseErrorCount: parseErrors.length,
      sameContextConflictCount: sameContextConflicts.length,
      highRiskConflictCount: highRiskConflicts.length,
      crossContextOverrideCount: crossContextOverrides.length,
      duplicateDeclarationGroupCount: duplicateDeclarations.length,
      importantDeclarationCount: importantDeclarations
    },
    parseErrors,
    highRiskConflicts,
    sameContextConflicts,
    crossContextOverrides,
    duplicateDeclarations
  };
}
