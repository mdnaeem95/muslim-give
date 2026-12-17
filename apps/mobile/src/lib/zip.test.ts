import {
  ZIP_BAD_TIME,
  ZIP_TOO_LARGE,
  checkZipLimits,
  createZip,
  crc32,
  dosStamp,
  type ZipSink,
} from './zip';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

interface Collected {
  readonly sink: ZipSink;
  readonly chunks: Uint8Array[];
  readonly all: () => Uint8Array;
}

function collect(): Collected {
  const chunks: Uint8Array[] = [];
  return {
    chunks,
    sink: {
      write: (chunk) => {
        chunks.push(chunk);
        return Promise.resolve();
      },
    },
    all: () => {
      const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
      let at = 0;
      for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
      }
      return out;
    },
  };
}

interface Read {
  readonly name: string;
  readonly data: Uint8Array;
  readonly crc: number;
  readonly flags: number;
  readonly method: number;
  readonly date: number;
  readonly time: number;
}

/** A small independent ZIP reader: the end record, then the table of contents, then each file. */
function readZip(zip: Uint8Array): Read[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  expect(view.getUint16(end + 8, true)).toBe(count);
  let at = view.getUint32(end + 16, true);
  expect(view.getUint32(end + 12, true)).toBe(end - at);
  const files: Read[] = [];
  for (let n = 0; n < count; n += 1) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const nameLength = view.getUint16(at + 28, true);
    const size = view.getUint32(at + 24, true);
    expect(view.getUint32(at + 20, true)).toBe(size);
    const local = view.getUint32(at + 42, true);
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    expect(view.getUint32(local + 18, true)).toBe(size);
    expect(view.getUint32(local + 22, true)).toBe(size);
    expect(view.getUint32(local + 14, true)).toBe(view.getUint32(at + 16, true));
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    const localName = new TextDecoder().decode(zip.subarray(local + 30, local + 30 + nameLength));
    expect(localName).toBe(name);
    const start = local + 30 + view.getUint16(local + 26, true);
    files.push({
      name,
      data: zip.subarray(start, start + size),
      crc: view.getUint32(at + 16, true),
      flags: view.getUint16(at + 8, true),
      method: view.getUint16(at + 10, true),
      date: view.getUint16(at + 14, true),
      time: view.getUint16(at + 12, true),
    });
    at += 46 + nameLength;
  }
  return files;
}

describe('crc32', () => {
  it('matches the standard check value and the empty input', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });
});

describe('dosStamp', () => {
  it('packs the date and time into two 16-bit fields, in two-second steps', () => {
    expect(dosStamp('2027-03-05T01:02:03.000Z')).toEqual({
      date: ((2027 - 1980) << 9) | (3 << 5) | 5,
      time: (1 << 11) | (2 << 5) | 1,
    });
  });

  it('never goes before 1980', () => {
    expect(dosStamp('1970-01-01T00:00:00.000Z').date >> 9).toBe(0);
  });

  it('refuses a stamp that is not an ISO time', () => {
    expect(() => dosStamp('yesterday')).toThrow(ZIP_BAD_TIME);
  });
});

describe('checkZipLimits', () => {
  it('accepts the largest plain ZIP and refuses one more file or byte', () => {
    expect(() => {
      checkZipLimits(0xffff, 0xffffffff);
    }).not.toThrow();
    expect(() => {
      checkZipLimits(0x10000, 1);
    }).toThrow(ZIP_TOO_LARGE);
    expect(() => {
      checkZipLimits(1, 0x100000000);
    }).toThrow(ZIP_TOO_LARGE);
  });
});

describe('createZip (R-EXP-04)', () => {
  it('writes a ZIP that an independent reader reads back, file by file', async () => {
    const { sink, all } = collect();
    const zip = createZip(sink, '2027-03-05T01:02:03.000Z');
    const picture = Uint8Array.from([0, 255, 1, 254, 2, 253]);
    await zip.add('donations.csv', bytes('a,b\r\n1,2\r\n'));
    await zip.add('receipts/2027-01-02-r1.jpg', picture);
    await zip.add('empty.txt', new Uint8Array(0));
    await zip.finish();
    const files = readZip(all());
    expect(files.map((file) => file.name)).toEqual([
      'donations.csv',
      'receipts/2027-01-02-r1.jpg',
      'empty.txt',
    ]);
    expect(new TextDecoder().decode(files[0]?.data)).toBe('a,b\r\n1,2\r\n');
    expect([...(files[1]?.data ?? [])]).toEqual([...picture]);
    expect(files[2]?.data.length).toBe(0);
    for (const file of files) {
      expect(file.crc).toBe(crc32(file.data));
      expect(file.method).toBe(0);
      expect(file.flags).toBe(0x0800);
      expect(file).toMatchObject(dosStamp('2027-03-05T01:02:03.000Z'));
    }
  });

  it('keeps non-ASCII names intact', async () => {
    const { sink, all } = collect();
    const zip = createZip(sink, '2027-03-05T01:02:03.000Z');
    await zip.add('resit/Masjid Al-Falāḥ ✓.txt', bytes('x'));
    await zip.finish();
    expect(readZip(all())[0]?.name).toBe('resit/Masjid Al-Falāḥ ✓.txt');
  });

  it('writes an empty ZIP that is just the end record', async () => {
    const { sink, all } = collect();
    await createZip(sink, '2027-03-05T01:02:03.000Z').finish();
    expect(all().length).toBe(22);
    expect(readZip(all())).toEqual([]);
  });

  it('hands each file to the sink as soon as it is added', async () => {
    const { sink, chunks } = collect();
    const zip = createZip(sink, '2027-03-05T01:02:03.000Z');
    await zip.add('a.txt', bytes('abc'));
    expect(chunks.length).toBe(2);
    expect(chunks[1]).toEqual(bytes('abc'));
  });

  it('stops when the sink fails', async () => {
    const failing: ZipSink = { write: () => Promise.reject(new Error('disk full')) };
    await expect(
      createZip(failing, '2027-03-05T01:02:03.000Z').add('a', bytes('x')),
    ).rejects.toThrow('disk full');
  });
});
