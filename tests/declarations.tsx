// npx tsc --noEmit --strict --module nodenext --jsx react-jsx tests/declarations.tsx
import { FileViewer, ImageIcon, getFileType, type ViewerFile } from "@ehfuse/file-viewer";
import { CadIcon, FileTypeIcon, ImageIcon as SubpathImageIcon } from "@ehfuse/file-viewer/icons";

const file: ViewerFile = { name: "report.pdf" };
<FileViewer open onClose={() => {}} file={file} />;
<FileTypeIcon fileName={file.name} />;
<CadIcon ext="dxf" />;

// @ts-expect-error A file must include its name.
const invalidFile: ViewerFile = { size: 512 };
// @ts-expect-error An unknown viewer prop must be rejected.
<FileViewer open onClose={() => {}} file={file} unknownProp />;
// @ts-expect-error File types are strings.
const invalidType: number = getFileType(file.name);
// @ts-expect-error Root icon exports must retain their SVG prop types.
<ImageIcon width={{}} />;
// @ts-expect-error The icons subpath should expose the same component type.
<SubpathImageIcon width={{}} />;
// @ts-expect-error CadIcon only accepts supported drawing extensions.
<CadIcon ext="pdf" />;
