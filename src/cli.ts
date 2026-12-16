#!/usr/bin/env bun
import { join, resolve } from 'node:path';
import { Command, CommanderError } from 'commander';
import { z } from 'zod';
import { version } from '../package.json';
import { artifactDirectory, setArtifactsDirectory } from './artifact-directory.ts';
import { assetAt, checkUniqueId, fieldAt, lineOffsets, nodeAt, type NodeEdit } from './document.ts';
import { ArtifactError, parseJson, validated } from './errors.ts';
import { childrenOf, fields, id as identifier, schemaVersion, types } from './schema.ts';
import type { Document } from './schema.ts';
import { editArtifact, createArtifact, readDocument } from './store.ts';
import { millis } from './content.ts';
import { acceptsFlag, addType, blockGuide, inputField } from './blocks.ts';

const defaultExportPaths = { html: 'exports/artifact.html', md: 'exports/markdown' };
const output = (value: unknown) => console.log(JSON.stringify(value));
const stdin = () => {
  if (process.stdin.isTTY) throw new ArtifactError('INPUT_REQUIRED', 'Pipe input to stdin or pass a file.');
  return Bun.stdin.stream();
};
const readText = (path: string) => (path === '-' ? Bun.stdin.text() : Bun.file(resolve(path)).text());
const integer = (value: string) => {
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number))
    throw new ArtifactError('INVALID_ARGUMENT', 'Expected a nonnegative integer.', { value });
  return number;
};
const revision = (value: string) => validated(z.int().positive(), integer(value));
const nodeId = (value: string) => validated(identifier, value);
const range = (value?: string): [number, number] | undefined => {
  if (value === undefined) return;
  const parts = value.split(':').map(integer);
  if (parts.length > 2) throw new ArtifactError('INVALID_RANGE', 'Use START:END or a single line number.');
  return [parts[0]!, parts[1] ?? parts[0]!];
};
const pair = (text: string) =>
  text.split(',').map((part) => (part.trim() === '' ? Number.NaN : Number(part)));

function outline(doc: Document, id: string, depth: number): unknown {
  checkUniqueId(doc, id);
  const node = nodeAt(doc, id);
  const title = 'title' in node.data ? node.data.title : undefined;
  const preview =
    'text' in node.data ? node.data.text : 'description' in node.data ? node.data.description : undefined;
  return {
    id,
    revision: node.revision,
    type: node.type,
    title,
    lang: node.type === 'artifact' ? node.data.lang : undefined,
    preview: preview?.slice(0, 100),
    childCount: node.children.length,
    ...(depth > 0 && node.children.length
      ? { children: node.children.map((child) => outline(doc, child, depth - 1)) }
      : {}),
  };
}

type AddOptions = Record<string, string | number | boolean | undefined> & {
  id?: string;
  parent?: string;
  before?: string;
  after?: string;
  source?: string;
};
type MoveOptions = Omit<Extract<NodeEdit, { op: 'move' }>, 'op'>;
type UpdateOptions = Pick<Extract<NodeEdit, { op: 'update' }>, 'id' | 'ifRevision' | 'field' | 'unset'> & {
  input?: string;
  value?: string;
  valueJson?: string;
  lines?: string;
};

function configureAddOptions(command: Command) {
  command
    .option('--id <id>', 'Node ID', nodeId)
    .option('--parent <id>', 'Parent node', nodeId)
    .option('--before <id>', 'Insert before this sibling', nodeId)
    .option('--after <id>', 'Insert after this sibling', nodeId)
    .option('--title <title>', 'Block title')
    .option('--description <text>', 'Description')
    .option('--text <text>', 'Text content')
    .option('--caption <text>', 'Media caption')
    .option('--alt <text>', 'Image alternative text')
    .option('--language <language>', 'Programming language for code highlighting')
    .option('--path <path>', 'Displayed file path')
    .option('--first-line <line>', 'Original first line', integer)
    .option('--input <path>', 'Read content from a file or stdin (-)')
    .option('--data <json>', 'Set structured properties as a JSON object')
    .option('--asset <id>', 'Reuse an imported asset')
    .option('--source <path>', 'Import a file, HTTPS URL or stdin (-)')
    .option('--ordered', 'Number the list')
    .option('--done', 'Mark this task as completed')
    .option('--layout <layout>', 'side-by-side or slider')
    .option('--status <status>', 'open, fixed, accepted or wontfix')
    .option('--severity <level>', 'info, low, medium, high or critical')
    .option('--recommendation <text>', 'Suggested fix')
    .option('--time <label>', 'Event time or date')
    .option('--author <name>', 'Quote attribution')
    .option('--kind <kind>', 'Chart kind, callout kind or annotation shape')
    .option('--start <time>', 'Start in seconds or MM:SS[.mmm]')
    .option('--end <time>', 'End in seconds or MM:SS[.mmm]')
    .option('--x-label <text>', 'Horizontal axis label')
    .option('--y-label <text>', 'Vertical axis label')
    .option('--at <x,y>', 'Point or rectangle origin')
    .option('--from <x,y>', 'Line start')
    .option('--to <x,y>', 'Line end')
    .option('--size <width,height>', 'Fractional rectangle dimensions')
    .option('--start-marker <marker>', 'none, dot or arrow')
    .option('--end-marker <marker>', 'none, dot or arrow')
    .option('--color <name>', 'blue, green, amber, red, white or black')
    .option('--thickness <size>', 'thin, normal or thick')
    .option('--pattern <pattern>', 'solid or dashed');
}

async function addNode(root: string, name: string, options: AddOptions) {
  const arrow = name === 'arrow';
  const type = addType(name);
  const data =
    options.data === undefined
      ? {}
      : validated(z.record(z.string(), z.unknown()), parseJson(String(options.data)));
  for (const [key, value] of Object.entries(options)) {
    if (!acceptsFlag(type, key, arrow))
      throw new ArtifactError('INVALID_ARGUMENT', 'Unsupported option for this block.', {
        type: name,
        field: key,
        help: `artifact add ${name} --help`,
      });
    if (Object.hasOwn(fields[type].shape, key)) data[key] = value;
  }
  const field = inputField(type);
  if (field && options.input !== undefined) {
    const value = await readText(String(options.input));
    data[field] = field === 'series' ? parseJson(value) : value;
  }
  if (type === 'cue') {
    if (options.start !== undefined) data.startMs = millis(String(options.start));
    if (options.end !== undefined) data.endMs = millis(String(options.end));
  }
  if (type === 'annotation') {
    if (options.text !== undefined) {
      data.description = options.text;
      delete data.text;
    }
    const shape = arrow ? 'line' : options.kind;
    if (shape === 'rectangle') {
      const [width, height] = pair(String(options.size));
      data.geometry = { shape, at: pair(String(options.at)), width, height };
    } else if (shape === 'point') data.geometry = { shape, at: pair(String(options.at)) };
    else if (shape === 'line') {
      data.geometry = {
        shape,
        from: pair(String(options.from)),
        to: pair(String(options.to)),
        startMarker: options.startMarker,
        endMarker: options.endMarker ?? (arrow ? 'arrow' : undefined),
      };
    } else if (shape !== undefined)
      throw new ArtifactError('INVALID_ARGUMENT', 'Choose rectangle, point or line.');
    const style = Object.fromEntries(
      ['color', 'thickness', 'pattern']
        .filter((key) => options[key] !== undefined)
        .map((key) => [key, options[key]]),
    );
    if (Object.keys(style).length)
      data.style = { ...(data.style as Record<string, unknown> | undefined), ...style };
  }
  if (options.source !== undefined && data.asset !== undefined)
    throw new ArtifactError('INVALID_ARGUMENT', 'Select one asset source.');
  const { id, parent, before, after, source } = options;
  return editArtifact(root, { op: 'add', type, data, id, parent, before, after, source }, stdin);
}

function summary(command: Command) {
  return { name: command.name(), description: command.description(), usage: command.usage() };
}

function catalog(command: Command) {
  const options = command.options.map((option) => ({
    flags: option.flags,
    description: option.description,
    required: option.mandatory,
  }));
  return {
    ...summary(command),
    options,
    ...(command.commands.length ? { commands: command.commands.map(summary) } : {}),
  };
}

function addHelp(command: Command) {
  const name = command.args.filter((arg) => !arg.startsWith('-')).at(-1);
  if (!name) {
    const { artifact: _, ...blocks } = blockGuide;
    return { ...summary(command), help: 'artifact add <type> --help', blocks };
  }
  const type = addType(name);
  const arrow = name === 'arrow';
  const parents = types.filter((parent) => childrenOf[parent]?.includes(type));
  const options = command.options
    .filter((option) => acceptsFlag(type, option.attributeName(), arrow))
    .map((option) => {
      const key = option.attributeName();
      let description = option.description;
      if (key === 'kind')
        description =
          type === 'annotation'
            ? 'point, rectangle or line'
            : type === 'chart'
              ? fields.chart.shape.kind.options.join(', ')
              : fields.callout.shape.kind.unwrap().options.join(', ');
      if (key === 'input' && type === 'chart')
        description = 'Read a JSON array of series from a file or stdin (-)';
      return { flags: option.flags, description, required: key === 'parent' && type !== 'section' };
    });
  return {
    name: 'add',
    type: name,
    description: blockGuide[arrow ? 'arrow' : type],
    usage: `artifact add <artifact-id> ${name} [options]`,
    parents,
    children: childrenOf[type] ?? [],
    schema: `artifact schema ${type}`,
    requiredFields: z.toJSONSchema(fields[type], { io: 'input' }).required ?? [],
    options,
  };
}

export async function run(args: string[]): Promise<unknown> {
  const program = new Command('artifact')
    .description('Create, edit and export portable artifacts.')
    .version(version)
    .exitOverride()
    .configureOutput({ writeOut: () => {}, writeErr: () => {} });
  let result: unknown;
  const config = program.command('config').description('Configure artifact storage for this user.');
  config
    .command('set <key> <path>')
    .description('Set artifacts-dir, the artifact directory for all projects.')
    .action(async (key: string, path: string) => {
      if (key !== 'artifacts-dir') {
        throw new ArtifactError('INVALID_ARGUMENT', 'The supported setting is artifacts-dir.', { key });
      }
      result = await setArtifactsDirectory(path);
    });
  program
    .command('create <artifact-id>')
    .description('Create an artifact with the given ID.')
    .option('--title <title>')
    .option('--description <text>')
    .option('--lang <tag>', 'Document language, e.g. ru or pt-BR. Defaults to en on export.')
    .action(async (id: string, options: { title?: string; description?: string; lang?: string }) => {
      const path = await artifactDirectory(id);
      result = {
        ...(await createArtifact(path, options.title ?? id, options.description, options.lang)),
        artifactId: id,
        path,
      };
    });
  program
    .command('outline <artifact-id>')
    .description('Read a compact tree.')
    .option('--id <id>')
    .option('--depth <depth>', 'Child depth', integer, 3)
    .action(async (id: string, options: { id?: string; depth: number }) => {
      const doc = await readDocument(await artifactDirectory(id));
      result = outline(doc, options.id ?? doc.root, options.depth);
    });
  program
    .command('get <artifact-id>')
    .description('Read one node, asset or field.')
    .requiredOption('--id <id>', 'Node ID', nodeId)
    .option('--field <field>')
    .option('--lines <range>')
    .action(async (id: string, options: { id: string; field?: string; lines?: string }) => {
      const doc = await readDocument(await artifactDirectory(id));
      checkUniqueId(doc, options.id);
      const item = Object.hasOwn(doc.assets, options.id) ? assetAt(doc, options.id) : nodeAt(doc, options.id);
      const lines = range(options.lines);
      if (options.field === undefined && !lines) {
        result = item;
        return;
      }
      const isNode = 'data' in item;
      if (!isNode && options.field === undefined)
        throw new ArtifactError('INVALID_RANGE', 'Select a text field with --field to read asset lines.');
      let value = fieldAt(isNode ? item.data : item, options.field ?? 'source');
      if (lines) {
        if (typeof value !== 'string')
          throw new ArtifactError('INVALID_RANGE', 'Line ranges apply to text only.');
        const [start, end] = lineOffsets(value, lines);
        value = value.slice(start, end);
      }
      result = isNode ? { id: item.id, revision: item.revision, value } : { id: item.id, value };
    });
  program
    .command('schema [type]')
    .description('Read the JSON Schema for a node.')
    .action((type: string | undefined) => {
      if (type) {
        const kind = validated(z.enum(types), type);
        result = {
          type: kind,
          description: blockGuide[kind],
          children: childrenOf[kind] ?? [],
          properties: z.toJSONSchema(fields[kind], { io: 'input' }),
        };
      } else result = { schemaVersion, types, guide: blockGuide, commands: program.commands.map(summary) };
    });
  const add = program
    .command('add <artifact-id> <type>')
    .description('Add a block. Run artifact add <type> --help for its options.');
  configureAddOptions(add);
  add.action(async (id: string, type: string, options: AddOptions) => {
    result = await addNode(await artifactDirectory(id), type, options);
  });
  program
    .command('import <artifact-id> <source>')
    .description('Import media from a path, HTTPS or stdin (-).')
    .option('--id <id>')
    .action(async (id: string, source: string, options: { id?: string }) => {
      result = await editArtifact(
        await artifactDirectory(id),
        { op: 'import', id: options.id, source },
        stdin,
      );
    });
  program
    .command('update <artifact-id>')
    .description('Update a field at a known node revision.')
    .requiredOption('--id <id>', 'Node ID', nodeId)
    .requiredOption('--if-revision <revision>', 'Revision returned by get', revision)
    .requiredOption('--field <field>')
    .option('--value <text>')
    .option('--value-json <json>')
    .option('--input <path>')
    .option('--unset', 'Remove an optional field.')
    .option('--lines <range>')
    .action(async (id: string, options: UpdateOptions) => {
      const root = await artifactDirectory(id);
      if (
        [options.value, options.valueJson, options.input, options.unset].filter(
          (value) => value !== undefined,
        ).length !== 1
      ) {
        throw new ArtifactError(
          'INVALID_ARGUMENT',
          'Select exactly one of --value, --value-json, --input or --unset.',
        );
      }
      const value =
        options.input !== undefined
          ? await readText(options.input)
          : options.valueJson !== undefined
            ? parseJson(options.valueJson)
            : options.value;
      result = await editArtifact(
        root,
        {
          op: 'update',
          id: options.id,
          ifRevision: options.ifRevision,
          field: options.field,
          value,
          unset: options.unset,
          lines: range(options.lines),
        },
        stdin,
      );
    });
  for (const name of ['move', 'remove'] as const) {
    const command = program
      .command(`${name} <artifact-id>`)
      .description(`${name === 'move' ? 'Move' : 'Remove'} a node at a known revision.`)
      .requiredOption('--id <id>', 'Node ID', nodeId)
      .requiredOption('--if-revision <revision>', 'Revision returned by get', revision);
    if (name === 'move')
      command
        .option('--parent <id>', 'Parent node', nodeId)
        .option('--before <id>', 'Insert before this sibling', nodeId)
        .option('--after <id>', 'Insert after this sibling', nodeId);
    command.action(async (id: string, options: MoveOptions) => {
      result = await editArtifact(await artifactDirectory(id), { op: name, ...options }, stdin);
    });
  }
  program
    .command('validate <artifact-id>')
    .description('Check an artifact for export readiness without writing files.')
    .action(async (id: string) => {
      const { validateArtifact } = await import('./validate.ts');
      result = await validateArtifact(await artifactDirectory(id));
    });
  program
    .command('export <artifact-id>')
    .description('Write one offline HTML file or a Markdown directory.')
    .requiredOption('--format <format>', 'Choose html or md.')
    .option(
      '--out <path>',
      `Override the artifact's default HTML file (${defaultExportPaths.html}) or Markdown directory (${defaultExportPaths.md}).`,
    )
    .option('--max-size <bytes>', 'Optional output limit in bytes', integer)
    .action(async (id: string, options: { format: string; out?: string; maxSize?: number }) => {
      const { exportArtifact } = await import('./render/export.ts');
      const root = await artifactDirectory(id);
      const format = validated(z.enum(['html', 'md']), options.format);
      const path = options.out ?? join(root, defaultExportPaths[format]);
      result = await exportArtifact(root, format, path, options.maxSize);
    });

  try {
    await program.parseAsync(args, { from: 'user' });
  } catch (error) {
    if (!(error instanceof CommanderError)) throw error;
    if (error.code === 'commander.version') return { version };
    if (error.code === 'commander.helpDisplayed' || error.code === 'commander.help') {
      const commandIndex = args.findIndex((arg) =>
        program.commands.some((candidate) => candidate.name() === arg),
      );
      const command = program.commands.find((candidate) => candidate.name() === args[commandIndex]);
      const subcommand = command?.commands.find((candidate) =>
        args.slice(commandIndex + 1).includes(candidate.name()),
      );
      if (command === add) return addHelp(add);
      return catalog(subcommand ?? command ?? program);
    }
    throw new ArtifactError('INVALID_ARGUMENT', error.message);
  }
  return result ?? catalog(program);
}

if (import.meta.main) {
  try {
    output({ ok: true, ...((await run(Bun.argv.slice(2))) as Record<string, unknown>) });
  } catch (error) {
    const failure =
      error instanceof ArtifactError
        ? error
        : new ArtifactError('IO_ERROR', error instanceof Error ? error.message : String(error));
    output({ ok: false, error: { code: failure.code, message: failure.message, ...failure.details } });
    process.exitCode = failure.code === 'REVISION_CONFLICT' ? 3 : 1;
  }
}
