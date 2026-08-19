import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** @template T */
export class JsonStore {
  /** @type {string} */
  #filePath;
  /** @type {() => T} */
  #createInitialState;
  /** @type {number} */
  #schemaVersion;
  /** @type {T | null} */
  #state = null;
  /** @type {Promise<unknown>} */
  #queue = Promise.resolve();

  /** @param {{ filePath: string, schemaVersion: number, createInitialState: () => T }} options */
  constructor({ filePath, schemaVersion, createInitialState }) {
    this.#filePath = filePath;
    this.#schemaVersion = schemaVersion;
    this.#createInitialState = createInitialState;
  }

  /** @returns {Promise<T>} */
  async read() {
    await this.#queue;
    await this.#load();
    return structuredClone(/** @type {T} */ (this.#state));
  }

  /**
   * @template Result
   * @param {(draft: T) => { changed: boolean, value: Result } | Promise<{ changed: boolean, value: Result }>} mutator
   * @returns {Promise<Result>}
   */
  async transact(mutator) {
    const operation = this.#queue.then(async () => {
      await this.#load();
      const draft = structuredClone(/** @type {T} */ (this.#state));
      const mutation = await mutator(draft);

      if (!mutation || typeof mutation.changed !== 'boolean') {
        throw new TypeError('Store mutations must return { changed, value }.');
      }

      if (mutation.changed) {
        await this.#write(draft);
        this.#state = draft;
      }

      return mutation.value;
    });

    this.#queue = operation.catch(() => undefined);
    return operation;
  }

  async #load() {
    if (this.#state !== null) return;

    try {
      const contents = await readFile(this.#filePath, 'utf8');
      const parsed = JSON.parse(contents);
      this.#assertState(parsed);
      this.#state = parsed;
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        const initialState = this.#createInitialState();
        this.#assertState(initialState);
        await this.#write(initialState);
        this.#state = initialState;
        return;
      }

      if (error instanceof SyntaxError) {
        throw new Error(`State file is not valid JSON: ${this.#filePath}`, { cause: error });
      }
      throw error;
    }
  }

  /** @param {unknown} state */
  #assertState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      throw new Error(`State file must contain an object: ${this.#filePath}`);
    }
    const actualSchemaVersion = 'schemaVersion' in state ? state.schemaVersion : undefined;
    if (actualSchemaVersion !== this.#schemaVersion) {
      throw new Error(
        `Unsupported state schema ${String(actualSchemaVersion)}; expected ${this.#schemaVersion}.`,
      );
    }
  }

  /** @param {T} state */
  async #write(state) {
    const directory = path.dirname(this.#filePath);
    const temporaryPath = `${this.#filePath}.${process.pid}.tmp`;
    await mkdir(directory, { recursive: true });
    await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    await rename(temporaryPath, this.#filePath);
  }
}
