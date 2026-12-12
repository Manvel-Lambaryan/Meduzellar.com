/**
 * Malware scanning (MA-DEC-038), independent of any provider. Every upload passes through a
 * scanner before it can be used; an error is never taken for "clean".
 */
export interface MediaScanner {
  readonly name: string;
  /** True only for a real engine with current signatures. Production refuses anything else. */
  readonly detectsMalware: boolean;
  /** Reads the whole file. Throws when it cannot decide. */
  scan(content: AsyncIterable<Buffer>): Promise<'clean' | 'infected'>;
}

/**
 * DEVELOPMENT AND TESTS ONLY. NOT MALWARE DETECTION. It recognizes one harmless, standard
 * test string (EICAR) so that the quarantine path can be exercised, and nothing else.
 */
export class DevelopmentTestScanner implements MediaScanner {
  readonly name = 'development-test-scanner';
  readonly detectsMalware = false;
  // In two pieces, so that this source file is not itself reported by a scanner.
  private readonly marker = Buffer.from('EICAR-STANDARD-' + 'ANTIVIRUS-TEST-FILE');

  async scan(content: AsyncIterable<Buffer>): Promise<'clean' | 'infected'> {
    let tail: Buffer = Buffer.alloc(0);
    let infected = false;
    for await (const piece of content) {
      const window = Buffer.concat([tail, piece]);
      if (window.includes(this.marker)) infected = true;
      tail = window.subarray(Math.max(0, window.length - this.marker.length + 1));
    }
    return infected ? 'infected' : 'clean';
  }
}

/** Refuses to run media in production without a real scanner (fail closed). */
export function requireScanner(scanner: MediaScanner, production: boolean): MediaScanner {
  if (production && !scanner.detectsMalware)
    throw new Error('Media needs a real malware scanner in production');
  return scanner;
}
