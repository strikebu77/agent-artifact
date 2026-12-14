#!/usr/bin/env bun
import { join, resolve } from 'node:path';
import { Command, CommanderError } from 'commander';
import { z } from 'zod';
import { version } from '../package.json';
import { artifactDirectory, setArtifactsDirectory } from './artifact-directory.ts';
import { assetAt, checkUniqueId, fieldAt, lineOffsets, nodeAt } from './document.ts';
import { ArtifactError, parseJson, validated } from './errors.ts';
import { childrenOf, fields, operationSchema, schemaVersion, types } from './schema.ts';
import type { Document, NodeType, Operation } from './schema.ts';
import { applyOperations, createArtifact, readDocument } from './store.ts';
import { millis } from './content.ts';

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

type AddOptions = Record<string, string | number | boolean | undefined>;
type MoveOptions = Omit<Extract<Operation, { op: 'move' }>, 'op'>;
type UpdateOptions = Pick<Extract<Operation, { op: 'update' }>, 'id' | 'ifRevision' | 'field' | 'unset'> & {
  input?: string;
  value?: string;
  valueJson?: string;
  lines?: string;
};

function configureAddOptions(command: Command) {
  const propertyKeys: string[] = [];
  const property = (flags: string, description?: string, parser?: typeof integer) => {
    const option = command.createOption(flags, description);
    if (parser) option.argParser(parser);
    command.addOption(option);
    propertyKeys.push(option.attributeName());
  };

  command.option('--id <id>').option('--parent <id>').option('--before <id>').option('--after <id>');
  property('--title <title>');
  property('--description <text>');
  property('--text <text>');
  property('--caption <text>');
  property('--alt <text>');
  property('--language <language>', 'Programming language for code highlighting.');
  property('--path <path>');
  property('--first-line <line>', 'Original first line', integer);
  command
    .option('--input <path>', 'Read source text or chart JSON from a path or stdin (-).')
    .option('--data <json>', 'Set typed properties as a JSON object.');
  property('--asset <id>');
  command.option('--source <path>', 'Local path, HTTPS URL or stdin (-).');
  property('--ordered');
  property('--done');
  property('--layout <layout>');
  property('--status <status>');
  property('--severity <level>');
  command
    .option('--kind <kind>', 'Chart kind, callout kind or annotation shape.')
    .option('--start <time>')
    .option('--end <time>');
  property('--x-label <text>');
  property('--y-label <text>');
  command
    .option('--at <x,y>')
    .option('--from <x,y>')
    .option('--to <x,y>')
    .option('--size <width,height>')
    .option('--start-marker <marker>')
    .option('--end-marker <marker>')
    .option('--color <name>')
    .option('--thickness <size>')
    .option('--pattern <pattern>');
  return propertyKeys;
}

async function addNode(root: string, name: string, options: AddOptions, propertyKeys: readonly string[]) {
  const arrow = name === 'arrow';
  const type: NodeType = validated(z.enum(types), arrow ? 'annotation' : name);
  const data =
    options.data === undefined
      ? {}
      : validated(z.record(z.string(), z.unknown()), parseJson(String(options.data)));
  for (const key of propertyKeys) if (options[key] !== undefined) data[key] = options[key];
  if (options.input !== undefined) {
    const value = await readText(String(options.input));
    switch (type) {
      case 'code':
      case 'mermaid':
        data.source = value;
        break;
      case 'diff':
        data.patch = value;
        break;
      case 'quote':
      case 'callout':
      case 'text':
      case 'check':
      case 'item':
        data.text = value;
        break;
      case 'chart':
        data.series = parseJson(value);
        break;
      default:
        throw new ArtifactError('INVALID_ARGUMENT', 'This type accepts properties or an asset source.', {
          type,
        });
    }
  }
  if (type === 'cue') {
    if (options.start !== undefined) data.startMs = millis(String(options.start));
    if (options.end !== undefined) data.endMs = millis(String(options.end));
  }
  if ((type === 'chart' || type === 'callout') && options.kind !== undefined) data.kind = options.kind;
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
  const operations: unknown[] = [];
  if (options.source !== undefined) {
    if (type !== 'image' && type !== 'video')
      throw new ArtifactError('INVALID_ARGUMENT', 'Only image and video accept --source.');
    if (options.asset !== undefined || options.input === '-')
      throw new ArtifactError('INVALID_ARGUMENT', 'Select one asset source.');
    data.asset = crypto.randomUUID();
    operations.push({ op: 'import', id: data.asset, source: options.source });
  }
  operations.push({
    op: 'add',
    type,
    data,
    id: options.id,
    parent: options.parent,
    before: options.before,
    after: options.after,
  });
  const { revision, results } = await applyOperations(root, operations, stdin);
  return { revision, node: results.at(-1), ...(results.length === 2 ? { asset: results[0] } : {}) };
}

interface CommandCatalog {
  name: string;
  description: string;
  usage: string;
  options: { flags: string; description: string; required: boolean }[];
  commands?: CommandCatalog[];
}

function catalog(command: Command): CommandCatalog {
  return {
    name: command.name(),
    description: command.description(),
    usage: command.usage(),
    options: command.options.map((option) => ({
      flags: option.flags,
      description: option.description,
      required: option.mandatory,
    })),
    ...(command.commands.length ? { commands: command.commands.map(catalog) } : {}),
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
    .requiredOption('--id <id>')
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
    .description('Read the JSON Schema for a node or batch operation.')
    .action((type: string | undefined) => {
      if (type === 'operations') {
        result = z.toJSONSchema(z.array(operationSchema), { io: 'input' });
        return;
      }
      if (type) {
        const kind = validated(z.enum(types), type);
        result = {
          type: kind,
          children: childrenOf[kind] ?? [],
          properties: z.toJSONSchema(fields[kind], { io: 'input' }),
        };
      } else result = { schemaVersion, types, commands: program.commands.map(catalog) };
    });
  const add = program
    .command('add <artifact-id> <type>')
    .description('Add a node. Use --parent for children.');
  const addPropertyKeys = configureAddOptions(add);
  add.action(async (id: string, type: string, options: AddOptions) => {
    result = await addNode(await artifactDirectory(id), type, options, addPropertyKeys);
  });
  program
    .command('import <artifact-id> <source>')
    .description('Import media from a path, HTTPS or stdin (-).')
    .option('--id <id>')
    .action(async (id: string, source: string, options: { id?: string }) => {
      result = await applyOperations(
        await artifactDirectory(id),
        [{ op: 'import', id: options.id, source }],
        stdin,
      );
    });
  program
    .command('update <artifact-id>')
    .description('Update a field at a known node revision.')
    .requiredOption('--id <id>')
    .requiredOption('--if-revision <revision>', 'Revision returned by get', integer)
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
      result = await applyOperations(
        root,
        [
          {
            op: 'update',
            id: options.id,
            ifRevision: options.ifRevision,
            field: options.field,
            value,
            unset: options.unset,
            lines: range(options.lines),
          },
        ],
        stdin,
      );
    });
  for (const name of ['move', 'remove'] as const) {
    const command = program
      .command(`${name} <artifact-id>`)
      .description(`${name === 'move' ? 'Move' : 'Remove'} a node at a known revision.`)
      .requiredOption('--id <id>')
      .requiredOption('--if-revision <revision>', 'Revision returned by get', integer);
    if (name === 'move') command.option('--parent <id>').option('--before <id>').option('--after <id>');
    command.action(async (id: string, options: MoveOptions) => {
      result = await applyOperations(await artifactDirectory(id), [{ op: name, ...options }], stdin);
    });
  }
  program
    .command('apply <artifact-id>')
    .description('Atomically apply a JSON array of operations.')
    .requiredOption('--input <path>')
    .action(async (id: string, options: { input: string }) => {
      const root = await artifactDirectory(id);
      const operations = validated(z.array(z.unknown()), parseJson(await readText(options.input)));
      if (
        options.input === '-' &&
        operations.some(
          (op) =>
            typeof op === 'object' &&
            op !== null &&
            'op' in op &&
            op.op === 'import' &&
            'source' in op &&
            op.source === '-',
        )
      ) {
        throw new ArtifactError(
          'AMBIGUOUS_STDIN',
          'Use a file or HTTPS URL for media when the batch is read from stdin.',
        );
      }
      result = await applyOperations(root, operations, stdin);
    });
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
      return catalog(subcommand ?? command ?? program);
    }
    throw new ArtifactError('INVALID_ARGUMENT', error.message);
  }
  return result ?? { commands: program.commands.map(catalog) };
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
