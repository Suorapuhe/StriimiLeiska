import { crc32 } from 'node:zlib';

/** Pienin mahdollinen zip ilman pakkausta, jotta erillistä kirjastoa ei tarvita. */
export function zip(files: [name: string, data: Uint8Array][]): Uint8Array {
  const body: Buffer[] = [], index: Buffer[] = [];
  let at = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x21, 8); // päiväys 1.1.1980, jotta tiedosto on aina samanlainen
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(data.length, 14); common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, n, data]);
    index.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00'), common, tail, n]));
    body.push(local);
    at += local.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...body, dir, end]);
}
