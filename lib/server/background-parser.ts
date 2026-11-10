import { getDocumentProxy } from 'unpdf';
import mammoth from 'mammoth';
import { zipSync } from 'fflate';
import { inflateRawSync } from 'node:zlib';
import { backgroundError, validateResumeText } from '@/lib/server/background-extraction';
const FILE_LIMIT = 5 * 1024 * 1024;
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++)
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(bytes: Uint8Array) { let crc = 0xffffffff; for (const b of bytes)
    crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }
function inspectZip(data: Uint8Array): Uint8Array {
    const invalid = () => backgroundError(422, 'RESUME_DAMAGED', '文档结构无法可靠读取，请重新导出或粘贴文本。');
    const limit = () => backgroundError(413, 'RESUME_EXPANSION_LIMIT', '文档解压后内容过大，请移除图片、附件或粘贴文本。');
    if (data.length < 22)
        invalid();
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let end = -1;
    for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--)
        if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === data.length) {
            end = i;
            break;
        }
    if (end < 0)
        invalid();
    const count = view.getUint16(end + 10, true), offset = view.getUint32(end + 16, true), size = view.getUint32(end + 12, true);
    if (view.getUint16(end + 4, true) || view.getUint16(end + 6, true) || view.getUint16(end + 8, true) !== count || offset + size !== end || count === 0xffff || offset === 0xffffffff)
        invalid();
    if (count > 1000)
        limit();
    const retained: Record<string, Uint8Array> = {};
    const names = new Set<string>();
    const spans: Array<[
        number,
        number
    ]> = [];
    let position = offset, total = 0;
    const allowed = new Set(['word/document.xml', '[Content_Types].xml', 'word/styles.xml', 'word/numbering.xml', 'word/footnotes.xml', 'word/endnotes.xml', 'word/comments.xml']);
    for (let n = 0; n < count; n++) {
        if (position + 46 > end || view.getUint32(position, true) !== 0x02014b50)
            invalid();
        const flags = view.getUint16(position + 8, true), method = view.getUint16(position + 10, true), crc = view.getUint32(position + 16, true), compressed = view.getUint32(position + 20, true), expanded = view.getUint32(position + 24, true), nameLength = view.getUint16(position + 28, true), extraLength = view.getUint16(position + 30, true), commentLength = view.getUint16(position + 32, true), local = view.getUint32(position + 42, true);
        if (flags & 1)
            backgroundError(422, 'RESUME_ENCRYPTED', '文件已加密，请解除密码或粘贴文本。');
        if (position + 46 + nameLength + extraLength + commentLength > end || !nameLength || ![0, 8].includes(method) || expanded === 0xffffffff || compressed === 0xffffffff)
            invalid();
        const name = new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(position + 46, position + 46 + nameLength));
        if (names.has(name) || name.startsWith('/') || name.includes('\\') || name.split('/').includes('..'))
            invalid();
        names.add(name);
        total += expanded;
        if (total > 20 * 1024 * 1024 || expanded > 5 * 1024 * 1024)
            limit();
        if (local + 30 > offset || view.getUint32(local, true) !== 0x04034b50 || view.getUint16(local + 6, true) !== flags || view.getUint16(local + 8, true) !== method)
            invalid();
        const localNameLength = view.getUint16(local + 26, true), localExtraLength = view.getUint16(local + 28, true), start = local + 30 + localNameLength + localExtraLength, finish = start + compressed;
        if (finish > offset || localNameLength !== nameLength || new TextDecoder().decode(data.subarray(local + 30, local + 30 + localNameLength)) !== name)
            invalid();
        if (!(flags & 8)) {
            if (view.getUint32(local + 14, true) !== crc || view.getUint32(local + 18, true) !== compressed || view.getUint32(local + 22, true) !== expanded)
                invalid();
        }
        else {
            let descriptor = finish;
            if (descriptor + 4 <= offset && view.getUint32(descriptor, true) === 0x08074b50)
                descriptor += 4;
            if (descriptor + 12 > offset || view.getUint32(descriptor, true) !== crc || view.getUint32(descriptor + 4, true) !== compressed || view.getUint32(descriptor + 8, true) !== expanded)
                invalid();
        }
        spans.push([local, finish]);
        // zlib enforces the REAL output bound during inflation, before allocating an
        // attacker-declared huge output. Every member is verified, even discarded media.
        let output: Uint8Array;
        try {
            output = method === 0 ? data.subarray(start, finish) : inflateRawSync(data.subarray(start, finish), { maxOutputLength: Math.max(1, expanded) });
        }
        catch {
            invalid();
        }
        if (output!.length !== expanded || crc32(output!) !== crc)
            invalid();
        if (allowed.has(name)) {
            if (output!.length > 2 * 1024 * 1024)
                limit();
            const xml = new TextDecoder('utf-8', { fatal: true }).decode(output!);
            if (/<!DOCTYPE|<!ENTITY/i.test(xml))
                invalid();
            retained[name] = output!;
        }
        position += 46 + nameLength + extraLength + commentLength;
    }
    if (position !== end || !retained['word/document.xml'] || !retained['[Content_Types].xml'])
        invalid();
    spans.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < spans.length; i++)
        if (spans[i][0] < spans[i - 1][1])
            invalid();
    const xml = new TextDecoder().decode(retained['word/document.xml']);
    if (/<(?:w:)?(?:txbxContent|altChunk|object)\b|<w:cols\b[^>]*w:num=["'][2-9]|<w:tbl\b[\s\S]*<w:tbl\b/i.test(xml))
        backgroundError(422, 'RESUME_COMPLEX_LAYOUT', '文档含文本框、分栏或复杂表格，无法保证读取顺序。请核对并粘贴纯文本。');
    // Media and relationships are deliberately excluded. Remove only image
    // reference attributes as well: Mammoth resolves these even for raw text,
    // and otherwise crashes on ordinary DOCX files containing a photo.
    // Preserve surrounding text and keep the complex-layout rejection above.
    for (const [name, content] of Object.entries(retained)) {
        const xml = new TextDecoder().decode(content).replace(
            /<(?:a:blip|v:imagedata)\b[^>]*>/g,
            tag => tag.replace(/\s+r:(?:embed|link|id)\s*=\s*(?:"[^"]*"|'[^']*')/g, ''),
        );
        retained[name] = new TextEncoder().encode(xml);
    }
    // Mammoth never receives the original archive: only bounded, CRC-verified XML,
    // with no relationships, external targets, embedded objects or media.
    return zipSync(retained, { level: 0 });
}
export async function parseResumeFile(bytes: Uint8Array, name: string): Promise<string> {
    if (!bytes.length)
        backgroundError(422, 'RESUME_EMPTY', '文件为空，请重新选择或粘贴文本。');
    if (bytes.length > FILE_LIMIT)
        backgroundError(413, 'RESUME_FILE_LIMIT', '文件超过 5MB，请压缩内容或粘贴文本。');
    const extension = name.split('.').at(-1)?.toLowerCase();
    try {
        if (extension === 'pdf') {
            if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-')
                backgroundError(422, 'RESUME_DAMAGED', 'PDF 已损坏，请重新导出或粘贴文本。');
            const pdf = await getDocumentProxy(bytes, { maxImageSize: 0, useSystemFonts: false, disableFontFace: true, useWorkerFetch: false, isOffscreenCanvasSupported: false });
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                if (pdf.numPages > 20)
                    backgroundError(413, 'RESUME_PAGE_LIMIT', 'PDF 超过 20 页，请保留相关页面或粘贴文本。');
                const extraction = (async () => { let text = ''; for (let page = 1; page <= pdf.numPages; page++) {
                    const p = await pdf.getPage(page);
                    const content = await p.getTextContent();
                    text += content.items.map(item => 'str' in item ? item.str + ('hasEOL' in item && item.hasEOL ? '\n' : ' ') : '').join('') + '\n';
                    if (text.length > 20000)
                        backgroundError(413, 'RESUME_TEXT_LIMIT', '文字超过 20000 字符，请删减后重新提交。');
                    p.cleanup();
                } return text; })();
                const text = await Promise.race([extraction, new Promise<never>((_, reject) => { timer = setTimeout(() => { void pdf.loadingTask.destroy(); reject(new Error('ParsingTimeout')); }, 20000); })]);
                return validateResumeText(text);
            }
            finally {
                if (timer)
                    clearTimeout(timer);
                await pdf.loadingTask.destroy();
            }
        }
        if (extension === 'docx') {
            if (bytes[0] === 0xd0 && bytes[1] === 0xcf)
                backgroundError(422, 'RESUME_ENCRYPTED', '文档可能已加密，请解除密码或粘贴文本。');
            if (bytes[0] !== 0x50 || bytes[1] !== 0x4b)
                backgroundError(422, 'RESUME_DAMAGED', 'DOCX 已损坏，请重新导出或粘贴文本。');
            const safeArchive = inspectZip(bytes);
            const result = await mammoth.extractRawText({ buffer: Buffer.from(safeArchive) });
            if (result.messages.some(m => m.type === 'error'))
                backgroundError(422, 'RESUME_LAYOUT', '文档无法可靠读取，请粘贴文本。');
            return validateResumeText(result.value);
        }
        backgroundError(415, 'RESUME_UNSUPPORTED', '仅支持 PDF、DOCX；其他格式请复制文字到粘贴输入框。');
    }
    catch (error) {
        if (error instanceof Error && 'status' in error)
            throw error;
        if (error instanceof Error && error.name === 'PasswordException')
            backgroundError(422, 'RESUME_ENCRYPTED', 'PDF 需要密码，请解除密码后上传或粘贴文本。');
        backgroundError(422, 'RESUME_UNREADABLE', '无法可靠解析文件（可能为空、扫描件、损坏或编码异常）。请重新导出文本型文件或粘贴文字。');
    }
}
export async function readResumeUpload(request: Request): Promise<{
    text: string;
    sourceKind: 'pasted' | 'uploaded';
}> {
    const reader = request.body?.getReader();
    if (!reader)
        backgroundError(422, 'RESUME_EMPTY', '没有提交内容。');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done)
                break;
            size += value.length;
            if (size > FILE_LIMIT + 65536) {
                await reader.cancel();
                backgroundError(413, 'RESUME_FILE_LIMIT', '上传内容超过 5MB，请删减后重试。');
            }
            chunks.push(value);
        }
    }
    finally {
        reader.releaseLock();
    }
    const body = Buffer.concat(chunks);
    const type = request.headers.get('content-type') || '';
    if (type.startsWith('application/json')) {
        let input: unknown;
        try {
            input = JSON.parse(body.toString('utf8'));
        }
        catch {
            backgroundError(400, 'RESUME_INVALID', '输入格式无效。');
        }
        if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => k !== 'text') || typeof (input as {
            text: unknown;
        }).text !== 'string')
            backgroundError(400, 'RESUME_INVALID', '请输入简历文本。');
        return { text: validateResumeText((input as {
                text: string;
            }).text), sourceKind: 'pasted' };
    }
    if (!type.startsWith('multipart/form-data;'))
        backgroundError(415, 'RESUME_UNSUPPORTED', '请上传 PDF、DOCX 或粘贴文本。');
    let form: FormData;
    try {
        form = await new Response(body, { headers: { 'Content-Type': type } }).formData();
    }
    catch {
        backgroundError(400, 'RESUME_INVALID', '上传格式无效，请重新选择文件。');
    }
    const file = form.get('file');
    if (!(file instanceof File) || [...form.keys()].some(k => k !== 'file') || form.getAll('file').length !== 1)
        backgroundError(400, 'RESUME_INVALID', '请选择一个 PDF 或 DOCX 文件。');
    return { text: await parseResumeFile(new Uint8Array(await file.arrayBuffer()), file.name), sourceKind: 'uploaded' };
}
