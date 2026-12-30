import type React from "react";
import type { ViewerToolbar, ViewerVariant } from "./toolbar.js";
import type { ViewerLabels } from "../i18n/messages.js";
export interface ViewerFile {
    name: string;
    url?: string;
    blob?: Blob;
    mimeType?: string;
    size?: number;
    previewUrl?: string;
    group?: string;
    thumbUrl?: string;
    [key: string]: unknown;
}
export interface FileViewerProps {
    open: boolean;
    onClose: () => void;
    file: ViewerFile | null;
    files?: ViewerFile[] | null;
    initialIndex?: number;
    loadFile?: (file: ViewerFile) => Promise<Blob>;
    convertOffice?: (blob: Blob, file: ViewerFile) => Promise<Blob>;
    renderCad?: (props: ViewerCadRenderProps) => React.ReactNode;
    onDownload?: (file: ViewerFile) => void | Promise<void>;
    onShare?: (file: ViewerFile) => void | Promise<void>;
    pdfAssetBase?: string;
    locale?: string;
    labels?: Partial<ViewerLabels>;
    pageNavPosition?: "toolbar" | "below";
    variant?: ViewerVariant;
    toolbar?: ViewerToolbar;
    swipe?: boolean;
    chrome?: "bar" | "floating";
}
export interface ViewerCadRenderProps {
    blob: Blob;
    file: ViewerFile;
    height: string;
}
export type ViewerFileType = "image" | "pdf" | "text" | "code" | "html" | "spreadsheet" | "video" | "audio" | "office" | "cad" | "unsupported";
