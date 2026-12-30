/**
 * FileViewer.tsx — 풀스크린 파일 미리보기 다이얼로그.
 *
 * 이미지/PDF/텍스트/코드/HTML/스프레드시트/비디오/오디오를 인앱으로 렌더한다.
 * 데이터 소스는 file.blob → loadFile 콜백 → file.url(fetch) 순으로 해석한다.
 *
 * @license MIT
 * @author KIM YOUNG JIN (ehfuse@gmail.com)
 */

import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from "react";
import { resolveViewerLabels } from "./i18n/messages.js";
import { resolveToolbar } from "./types/toolbar.js";
import {
    Dialog,
    Slide,
    DialogTitle,
    DialogContent,
    Drawer,
    IconButton,
    Box,
    CircularProgress,
    Typography,
    Tooltip,
    Button,
    Tabs,
    Tab,
    Snackbar,
    TextField,
    useMediaQuery,
    useTheme,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import MenuIcon from "@mui/icons-material/Menu";
import ShareIcon from "@mui/icons-material/Share";
import DownloadIcon from "@mui/icons-material/Download";
import PrintIcon from "@mui/icons-material/Print";
// 확대/축소는 돋보기 대신 +/- 글리프를 쓴다(모바일에서 의미가 더 즉각적).
import AddIcon from "@mui/icons-material/Add";
import RemoveIcon from "@mui/icons-material/Remove";
import RotateLeftIcon from "@mui/icons-material/RotateLeft";
import RotateRightIcon from "@mui/icons-material/RotateRight";
import FitScreenIcon from "@mui/icons-material/FitScreen";
import KeyboardArrowLeftIcon from "@mui/icons-material/KeyboardArrowLeft";
import KeyboardArrowRightIcon from "@mui/icons-material/KeyboardArrowRight";
import TextSnippetIcon from "@mui/icons-material/TextSnippet";
import VideoFileIcon from "@mui/icons-material/VideoFile";
import AudioFileIcon from "@mui/icons-material/AudioFile";
import DescriptionIcon from "@mui/icons-material/Description";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import CodeIcon from "@mui/icons-material/Code";
import TableViewIcon from "@mui/icons-material/TableView";
import { Document, Page, pdfjs } from "react-pdf";
import Editor from "@monaco-editor/react";
import Spreadsheet from "react-spreadsheet";
import * as XLSX from "xlsx";
import { readStyledWorkbook, type StyledWorkbook } from "./utils/excelStyledHtml.js";
import { LoadingProgress } from "@ehfuse/mui-fadeout-loading-progress";

import type { ViewerFile, FileViewerProps } from "./types/file.js";
import { resolveFileType as resolveFileTypeByName, getEditorLanguage, getFileType } from "./utils/fileType.js";
import { saveBlobAsFile } from "./utils/download.js";
import { convertBlobToPng } from "./utils/image.js";
import { useIsMobile } from "./hooks/useIsMobile.js";
import { ImageIcon } from "./icons/ImageIcon.js";
import { PdfIcon } from "./icons/PdfIcon.js";
import { CadIcon } from "./icons/CadIcon.js";

// PDF.js 자산 로컬 호스팅 기본 경로. 소비 프로젝트가 scripts/setup-pdfjs.mjs 로 정적 폴더에 채운다.
// CDN 고정 버전을 쓰면 pdfjs-dist 업그레이드 시 API/Worker 버전이 어긋나 PDF 로드가 실패한다.
const DEFAULT_PDFJS_ASSET_BASE = "/pdfjs";

// PDF 페이지와 뷰어 경계 사이 여백(px). 이 값을 뺀 영역에 페이지를 꽉 맞춘다.
const PDF_VIEWER_GUTTER = 32;
// 뷰어 크기 실측 전이거나 비정상적으로 좁을 때 사용할 최소 렌더 폭(px).
const PDF_MIN_RENDER_WIDTH = 240;
// 캔버스 한 변의 안전 상한(px). 브라우저 한계(약 16384)를 넘으면 렌더가 통째로 실패한다.
const PDF_MAX_CANVAS_PX = 8192;

// PDF 배율 한계. 표시 폭은 배율대로 커지되 canvas 렌더 해상도는 PDF_MAX_CANVAS_PX 에서 캡되고,
// 그 이상은 CSS 로 늘려 보여준다(고배율에서 약간 소프트해지는 대신 메모리 안전).
const PDF_MIN_SCALE = 0.25;
const PDF_MAX_SCALE = 8;
/** 사진 최대 배율 — PDF 와 같게(0.2.27, 3배는 작품 세부를 보기에 모자랐다) */
const IMAGE_MAX_SCALE = 10;

// 모바일 PDF 오버스크롤: 문서를 이 폭(px)만 화면에 남는 위치까지 자유롭게 밀 수 있다.
// 문서 둘레에 (뷰포트 - 이 값) 만큼 스크롤 여백을 둬서, 핀치로 구석에 밀어둔 위치도
// 스크롤 좌표로 그대로 표현된다(→ 손을 떼도 가운데로 튕겨오지 않는다).
const PDF_OVERSCROLL_MIN_VISIBLE = 80;

// 이미지 이동(팬/핀치) 시 화면에 최소한 남아야 하는 이미지 폭(px).
// 가장자리에서 뚝 멈추지 않고 여유 있게 밀 수 있되 완전히 사라지지는 않는 한계다.
const IMAGE_MIN_VISIBLE_PX = 80;

// 파일 타입별 아이콘 반환
const getFileIcon = (fileType: string, fileName = "") => {
    switch (fileType) {
        case "image":
            return <ImageIcon />;
        case "pdf":
            return <PdfIcon />;
        case "text":
            return <TextSnippetIcon sx={{ mr: 1, color: "#66BB6A" }} />; // 녹색
        case "spreadsheet":
            return <TableViewIcon sx={{ mr: 1, color: "#4CAF50" }} />; // 초록색
        case "html":
            return <CodeIcon sx={{ mr: 1, color: "#E91E63" }} />; // 핑크색
        case "code":
            return <CodeIcon sx={{ mr: 1, color: "#2196F3" }} />; // 파란색
        case "video":
            return <VideoFileIcon sx={{ mr: 1, color: "#AB47BC" }} />; // 보라색
        case "audio":
            return <AudioFileIcon sx={{ mr: 1, color: "#FF7043" }} />; // 주황색
        case "office":
            return <DescriptionIcon sx={{ mr: 1, color: "#FFA726" }} />; // 골드색
        case "cad":
            return <CadIcon ext={/\.dxf$/i.test(fileName) ? "dxf" : "dwg"} />;
        default:
            return <InsertDriveFileIcon sx={{ mr: 1, color: "#78909C" }} />; // 회색
    }
};

// PDF 페이지의 회전값을 안전하게 가져오는 헬퍼
const getPdfPageRotation = (page: any): number => {
    if (typeof page?.rotate === "number") return page.rotate;
    if (typeof page?._pageInfo?.rotate === "number") return page._pageInfo.rotate;
    return 0;
};

// PDF 로 바꿔 받은 문서 표시 — 이름은 .docx 그대로라 확장자 판별로는 PDF 가 안 된다. detectedMime 에 이 값을 실어 구분한다.
const CONVERTED_PDF_MIME = "application/pdf;converted";
/** 오른쪽에서 왼쪽으로 밀려 들어오는 전환 — 폰의 전체 화면 뷰어가 쓴다. */
const SlideLeft = React.forwardRef(function SlideLeft(props: any, ref: React.Ref<unknown>) {
    return <Slide direction="left" ref={ref} {...props} />;
});

const resolveFileType = (fileName: string, mime: string) => (mime === CONVERTED_PDF_MIME ? "pdf" : resolveFileTypeByName(fileName, mime));

// 풀스크린 파일 미리보기 다이얼로그 컴포넌트

/** react-pdf 가 여는 PDF 문서(PDFDocumentProxy) — Page 의 pdf 속성 꼴. */
type PdfDocument = Exclude<NonNullable<React.ComponentProps<typeof Page>["pdf"]>, false>;

/**
 * 썸네일 한 칸 — 화면(썸네일 목록의 보이는 자리 · 위아래 400px)에 들어온 뒤에만 그린다. 한 번 그린 것은 그대로 둔다.
 * 전에는 모든 쪽을 처음부터 그려 본문 첫 쪽과 그리기를 다퉜다(0.2.43).
 */
function LazyThumbnail({ ready, children }: { ready: boolean; children: React.ReactNode }) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [seen, setSeen] = useState(false);
    useEffect(() => {
        const element = ref.current;
        if (!element || seen) return;
        if (typeof IntersectionObserver === "undefined") {
            setSeen(true);
            return;
        }
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                setSeen(true);
                observer.disconnect();
            }
        }, { rootMargin: "400px 0px" });
        observer.observe(element);
        return () => observer.disconnect();
    }, [seen]);
    return (
        <div ref={ref} style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {seen && ready ? children : null}
        </div>
    );
}

export const FileViewer: React.FC<FileViewerProps> = ({
    open,
    onClose,
    file: fileProp,
    files = null,
    initialIndex = 0,
    loadFile,
    onDownload,
    onShare,
    pdfAssetBase = DEFAULT_PDFJS_ASSET_BASE,
    convertOffice,
    renderCad,
    locale,
    labels,
    pageNavPosition = "toolbar",
    variant = "full",
    toolbar,
    swipe = true,
    chrome = "bar",
}) => {
    // 머리줄에 무엇을 보일지 — 기본(full)은 예전 그대로 전부다.
    const show = useMemo(() => resolveToolbar(variant, toolbar), [variant, toolbar]);
    // 화면 문구 — 언어를 안 주면 예전처럼 한국어다.
    const t = useMemo(() => resolveViewerLabels(locale, labels), [locale, labels]);
    // 모바일(lg 미만) — 좁은 화면에선 "화면에 맞추기" 버튼을 숨긴다(핀치/±로 대체).
    const isMobile = useIsMobile();
    // sm 이하(아주 좁은 폭): 페이지 표시를 "1/1" 대신 현재 페이지만 보여준다.
    const muiTheme = useTheme();
    const isNarrow = useMediaQuery(muiTheme.breakpoints.down("sm"));
    // 다중 파일 — files 를 주면 이전/다음으로 넘겨 본다(기존 file 단일 사용과 호환).
    // 닫히는 동안(창이 사라지는 효과 중)에는 마지막 파일을 붙든다 — 소비처가 닫으며 file 을 null 로 비우면 머리줄 아이콘
    // (확대 · 회전 · 내려받기 …)이 효과가 끝나기 전에 먼저 사라져 보였다(0.2.x, 2026-10-30 사용자 지적).
    const lastFilePropRef = useRef<ViewerFile | null>(null);
    const lastFilesRef = useRef<ViewerFile[] | null>(null);
    if (fileProp) lastFilePropRef.current = fileProp;
    if (files && files.length > 0) lastFilesRef.current = files;
    const keptFileProp = fileProp ?? (open ? null : lastFilePropRef.current);
    const keptFiles = files && files.length > 0 ? files : open ? files : lastFilesRef.current;
    const fileList = useMemo<ViewerFile[]>(() => (keptFiles && keptFiles.length > 0 ? keptFiles : []), [keptFiles]);
    const [fileIndex, setFileIndex] = useState(0);
    useEffect(() => {
        if (!open) return;
        setFileIndex(fileList.length > 0 ? Math.min(Math.max(initialIndex, 0), fileList.length - 1) : 0);
    }, [open, initialIndex, fileList]);
    /*
     * 파일 넘김 효과(0.2.52 — 하디링크 사용자 지정 "자연스럽게 넘어가도록").
     * 본문을 감싼 층(slideRef)을 옮긴다 — 밀 때는 손가락을 따라오고, 넘기면 지금 파일이 옆으로 빠진 뒤 새 파일이 반대쪽에서 미끄러져 들어온다.
     * 단추 · 방향키 · 썸네일로 넘길 때는 들어오는 것만 한다. 사용자가 움직임 줄이기를 켰으면 하지 않는다.
     */
    const slideRef = useRef<HTMLDivElement | null>(null);
    const slideDirRef = useRef(0); // 다음 파일이 들어올 쪽 — 1 은 오른쪽에서(다음), -1 은 왼쪽에서(이전)
    const reduceMotion = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const moveToFile = useCallback(
        (next: number) => {
            setFileIndex((current) => {
                const target = Math.min(Math.max(next, 0), Math.max(fileList.length - 1, 0));
                if (target !== current && !reduceMotion) slideDirRef.current = target > current ? 1 : -1;
                return target;
            });
        },
        [fileList.length, reduceMotion],
    );
    useLayoutEffect(() => {
        const el = slideRef.current;
        const dir = slideDirRef.current;
        slideDirRef.current = 0;
        if (!el) return;
        if (!dir) {
            el.style.transition = "none";
            el.style.transform = "";
            return;
        }
        el.style.transition = "none";
        el.style.transform = `translateX(${dir * Math.round(el.clientWidth * 0.35)}px)`;
        el.style.opacity = "0";
        void el.offsetWidth; // 시작 자리를 먼저 그리게 한다
        el.style.transition = "transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.2s ease-out";
        el.style.transform = "translateX(0)";
        el.style.opacity = "1";
        // 들어온 뒤에는 변환을 지운다 — 변환이 남아 있으면 안쪽의 고정(fixed) 요소가 이 층을 기준으로 놓인다.
        // 시간으로 지우면 느린 기기에서 효과가 덜 끝난 채 지워져 마지막에 툭 튄다 — 옮김이 실제로 끝났을 때 지운다(못 받으면 0.6초 뒤).
        const finish = () => {
            el.removeEventListener("transitionend", onEnd);
            window.clearTimeout(fallback);
            el.style.transition = "none";
            el.style.transform = "";
            el.style.opacity = "";
        };
        const onEnd = (event: TransitionEvent) => {
            if (event.target === el && event.propertyName === "transform") finish();
        };
        el.addEventListener("transitionend", onEnd);
        const fallback = window.setTimeout(finish, 600);
        return () => {
            el.removeEventListener("transitionend", onEnd);
            window.clearTimeout(fallback);
        };
    }, [fileIndex]);
    // 아래 전체 로직이 보는 활성 파일 — 인덱스가 바뀌면 로드 체인이 새 파일로 다시 돈다.
    const file = fileList.length > 0 ? (fileList[fileIndex] ?? keptFileProp) : keptFileProp;
    // 지금 파일이 든 묶음의 순번들(0.2.41) — 두 장 이상일 때만 아래 썸네일 줄을 띄운다.
    const groupIndices = useMemo(() => {
        const group = typeof file?.group === "string" ? file.group : "";
        if (!group || fileList.length < 2) return [] as number[];
        return fileList.reduce<number[]>((list, item, index) => (item.group === group ? [...list, index] : list), []);
    }, [file, fileList]);
    const groupStripRef = useRef<HTMLDivElement | null>(null);
    // 지금 썸네일이 줄 밖이면 보이게 민다.
    useEffect(() => {
        groupStripRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [fileIndex, groupIndices]);
    const lastDarkRef = useRef(false);
    const [loading, setLoading] = useState(true);
    const [showLoading, setShowLoading] = useState(false); // 로딩 표시 상태 관리
    const [fileUrl, setFileUrl] = useState<string>("");
    const [scale, setScale] = useState(1.0); // PDF와 이미지 모두 scale 사용
    const [rotation, setRotation] = useState(0);
    const [error, setError] = useState<string>("");
    const [detectedMime, setDetectedMime] = useState<string>(""); // 로드한 blob의 MIME (확장자 없을 때 타입 폴백)
    const [textContent, setTextContent] = useState<string>(""); // 텍스트 파일 내용
    const [textFontSize, setTextFontSize] = useState<number>(14); // 텍스트 파일 폰트 크기
    const [htmlContent, setHtmlContent] = useState<string>(""); // HTML 파일 내용
    const [htmlViewMode, setHtmlViewMode] = useState<"source" | "preview">("preview"); // HTML 뷰 모드
    const [spreadsheetData, setSpreadsheetData] = useState<any[][]>([]); // 스프레드시트 데이터
    // 서식을 살린 엑셀(.xlsx) 표 — exceljs 로 읽힌 때만(0.2.38). 없으면 위 spreadsheetData(값만)로 그린다.
    const [styledBook, setStyledBook] = useState<StyledWorkbook | null>(null);
    const [cadBlob, setCadBlob] = useState<Blob | null>(null); // 도면 원본(renderCad 칸에 넘긴다, 0.2.46)
    const [worksheetNames, setWorksheetNames] = useState<string[]>([]); // 워크시트 이름 목록
    const [selectedWorksheet, setSelectedWorksheet] = useState<string>(""); // 선택된 워크시트
    const [workbookData, setWorkbookData] = useState<any>(null); // 전체 워크북 데이터
    const [worksheetLoading, setWorksheetLoading] = useState<boolean>(false); // 워크시트 로딩 상태
    const [loadingVisible, setLoadingVisible] = useState<boolean>(true); // 로딩 컴포넌트 표시 상태
    const [copyNotice, setCopyNotice] = useState<string>(""); // 이미지 복사(Ctrl+C) 결과 안내

    // PDF 관련 상태
    const [numPages, setNumPages] = useState<number>();
    // 본문이 연 PDF 문서 — 썸네일이 같은 것을 쓴다(쪽마다 문서를 새로 열면 N+1 번 받아 해석해 느렸다, 0.2.43).
    const [pdfDoc, setPdfDoc] = useState<PdfDocument | null>(null);
    // 본문 첫 쪽이 그려졌는가 — 썸네일은 그 뒤에 그린다(첫 쪽과 그리기를 다투지 않게).
    const [pdfFirstPainted, setPdfFirstPainted] = useState(false);
    // 같은 문서를 ref 로도 — 첫 쪽이 그려진 순간의 처리기는 문서가 열리기 전 상태를 들고 있을 수 있다(미리 그리기가 첫 넘김을 놓쳤다).
    const pdfDocRef = useRef<PdfDocument | null>(null);
    const [pdfPassword, setPdfPassword] = useState<string>(""); // 사용자가 넣은 PDF 암호
    const [pdfPasswordAsk, setPdfPasswordAsk] = useState<"" | "need" | "wrong">(""); // 암호를 묻는 중인가(wrong = 틀려서 다시)
    const [pdfPasswordInput, setPdfPasswordInput] = useState<string>("");
    const [pageNumber, setPageNumber] = useState<number>(1);
    // 모바일: 페이지 썸네일 사이드바를 드로어로 여닫는다(헤더 메뉴 아이콘 토글).
    const [thumbnailDrawerOpen, setThumbnailDrawerOpen] = useState<boolean>(false);
    const [pdfOrientation, setPdfOrientation] = useState<"portrait" | "landscape">("portrait");
    const [pageBaseRotation, setPageBaseRotation] = useState<number>(0); // PDF 페이지 자체에 기록된 회전값
    const [pageAspect, setPageAspect] = useState<number>(0); // 원본 페이지 가로/세로 비율
    const [viewerSize, setViewerSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 }); // 뷰어 영역 실측 크기

    // 썸네일 각 항목 및 사이드바 컨테이너 ref
    const thumbnailRefs = useRef<(HTMLDivElement | null)[]>([]);
    const sidebarRef = useRef<HTMLDivElement | null>(null);
    // 메인 PDF 뷰어 영역 ref (표시 크기를 실측해 렌더 해상도를 정한다)
    const pdfViewerRef = useRef<HTMLDivElement | null>(null);
    const pdfResizeObserverRef = useRef<ResizeObserver | null>(null);
    // 두-손가락 스크롤 차단용 non-passive touchmove 리스너 해제 함수(attachPdfViewer 에서 등록)
    const pdfTouchBlockCleanupRef = useRef<(() => void) | null>(null);

    /**
     * PDF 뷰어 영역에 ResizeObserver 를 붙이는 callback ref.
     * 이 영역은 로딩이 끝난 뒤에야 마운트되므로 useEffect 의존성으로는 시점을 못 맞춘다.
     * (실제로 마운트되는 순간)에 관측을 시작해야 첫 렌더부터 올바른 해상도가 나온다.
     */
    const attachPdfViewer = useCallback((element: HTMLDivElement | null) => {
        pdfResizeObserverRef.current?.disconnect();
        pdfTouchBlockCleanupRef.current?.();
        pdfTouchBlockCleanupRef.current = null;
        pdfViewerRef.current = element;

        if (!element) {
            pdfResizeObserverRef.current = null;
            return;
        }

        // 핀치(두 손가락) 중 브라우저의 두-손가락 스크롤이 우리 transform 과 동시에 움직여 덜컹거린다.
        // touchAction: pan-x pan-y 는 한 손가락 스크롤용으로 유지하고, 두 손가락 touchmove 만 막는다.
        // (React 합성 이벤트는 passive 라 preventDefault 로 스크롤을 못 막는다 — non-passive 로 직접 등록)
        const blockTwoFingerScroll = (ev: TouchEvent) => {
            if (ev.touches.length >= 2) ev.preventDefault();
        };
        element.addEventListener("touchmove", blockTwoFingerScroll, { passive: false });
        pdfTouchBlockCleanupRef.current = () => element.removeEventListener("touchmove", blockTwoFingerScroll);

        const observer = new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (rect) {
                setViewerSize({ width: rect.width, height: rect.height });
            }
        });
        observer.observe(element);
        pdfResizeObserverRef.current = observer;

        // 관측 콜백 전에도 즉시 1회 반영해 첫 렌더가 기본값(600)으로 새지 않게 한다.
        const rect = element.getBoundingClientRect();
        setViewerSize({ width: rect.width, height: rect.height });
    }, []);

    // 드래그 스크롤 관련 상태
    const [isDragging, setIsDragging] = useState(false);
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
    const [scrollStart, setScrollStart] = useState({ x: 0, y: 0 });

    /** blob 데이터를 파일 타입에 맞는 뷰어 상태로 반영한다. */
    const applyBlobPreview = useCallback(async (blob: Blob, fileName: string) => {
        const url = URL.createObjectURL(blob);
        setFileUrl(url);

        // 확장자가 없거나 알 수 없는 경우 blob MIME 으로 타입을 폴백 판별한다.
        setDetectedMime(blob.type || "");
        const fileType = resolveFileType(fileName, blob.type || "");
        if (fileType === "cad") {
            setCadBlob(blob); // 도면은 소비처 칸(renderCad)이 원본으로 그린다(0.2.46)
            return;
        }
        if (fileType === "text" || fileType === "code") {
            const text = await blob.text();
            setTextContent(text);
            return;
        }

        if (fileType === "html") {
            const text = await blob.text();
            setHtmlContent(text);
            return;
        }

        if (fileType !== "spreadsheet") {
            return;
        }

        const extension = fileName.split(".").pop()?.toLowerCase() || "";
        if (extension === "csv") {
            const text = await blob.text();
            const rows = text.split("\n").map((row) => row.split(",").map((cell) => ({ value: cell.trim() })));
            setSpreadsheetData(rows);
            return;
        }

        if (extension === "xls" || extension === "xlsx") {
            setWorksheetLoading(true);
            setLoadingVisible(true);

            const arrayBuffer = await blob.arrayBuffer();
            // .xlsx 는 서식 그대로(exceljs, 0.2.38) — 불러오지 못하거나 못 읽으면(설치 안 됨 · 깨진 파일) 아래 값만 그리는 길로.
            if (extension === "xlsx") {
                try {
                    const styled = await readStyledWorkbook(arrayBuffer.slice(0));
                    setStyledBook(styled);
                    setWorksheetNames(styled.names);
                    setSelectedWorksheet(styled.names[0]);
                    setLoadingVisible(false);
                    return;
                } catch (error) {
                    console.debug("서식 엑셀 미리보기 실패 — 값만 그린다:", error);
                }
            }
            const workbook = XLSX.read(arrayBuffer, { type: "array" });
            setWorksheetNames(workbook.SheetNames);
            setWorkbookData(workbook);

            const firstSheetName = workbook.SheetNames[0];
            setSelectedWorksheet(firstSheetName);
            loadWorksheetData(workbook, firstSheetName);
        }
    }, []);

    // 마지막으로 로드한 blob — 다운로드 기본 동작이 재요청 없이 재사용한다.
    const loadedBlobRef = useRef<Blob | null>(null);

    /** 파일의 blob 데이터를 얻는다. 우선순위: file.blob → loadFile 콜백 → file.url fetch. */
    const resolveFileBlob = useCallback(
        async (target: ViewerFile): Promise<Blob> => {
            if (target.blob) {
                return target.blob;
            }
            if (loadFile) {
                return await loadFile(target);
            }
            if (target.url) {
                const response = await fetch(target.url);
                if (!response.ok) {
                    throw new Error("파일을 불러올 수 없습니다.");
                }
                return await response.blob();
            }
            throw new Error("파일 데이터 소스(blob/url/loadFile)가 없습니다.");
        },
        [loadFile]
    );

    // 파일이 변경될 때마다 미리보기 URL 생성
    /** 모든 보기 상태를 처음으로 — 닫힘 효과가 **끝난 뒤**(Dialog onExited)에 부른다. 닫는 순간 지우면 머리줄 · 본문이 효과 중에 비어 보인다. */
    const resetViewState = () => {
        if (fileUrl) {
            URL.revokeObjectURL(fileUrl);
        }
        loadedBlobRef.current = null;
        setFileUrl("");
        setTextContent("");
        setHtmlContent("");
        setSpreadsheetData([]);
        setTextFontSize(14);
        setScale(1.0);
        setRotation(0);
        imageViewRef.current = { scale: 1, tx: 0, ty: 0, rotation: 0 };
        setWorksheetNames([]);
        setSelectedWorksheet("");
        setWorkbookData(null);
        setStyledBook(null);
        setWorksheetLoading(false);
        setError("");
        setPdfPassword("");
        setPdfPasswordAsk("");
        setPdfPasswordInput("");
        setNumPages(undefined);
        setPageNumber(1);
        pdfPageCacheRef.current.clear(); // 다른 파일의 그림을 보이지 않게
        setPdfOrientation("portrait");
        setPageBaseRotation(0);
        setPageAspect(0);
        lastFilePropRef.current = null;
        lastFilesRef.current = null;
    };

    useEffect(() => {
        if (file && open) {
            generateFileUrl();
        } else if (open) {
            // 열린 채 파일만 비었으면 바로 지운다. 닫힘은 onExited 가 지운다.
            resetViewState();
        }

        return () => {
            // 컴포넌트 언마운트 시 URL 정리
            if (fileUrl) {
                URL.revokeObjectURL(fileUrl);
            }
        };
    }, [file, open]);

    // 다른 파일로 바뀌면 앞 문서를 놓는다(썸네일이 옛 문서로 그리지 않게).
    useEffect(() => {
        setPdfDoc(null);
        pdfDocRef.current = null;
        setPdfFirstPainted(false);
    }, [fileUrl]);

    // PDF 관련 함수들
    const onDocumentLoadSuccess = (pdf: PdfDocument) => {
        const { numPages } = pdf;
        setPdfDoc(pdf);
        pdfDocRef.current = pdf;
        setPdfFirstPainted(false);
        setLoading(false);
        pdfPageCacheRef.current.clear();
        setNumPages(numPages);
        setPageNumber(1);
        pdfCenterPendingRef.current = true; // 새 문서는 첫 렌더에서 가운데로
    };

    // PDF 페이지 로드 성공 시 방향성 검사
    const onPageLoadSuccess = (page: any) => {
        // 페이지 뷰포트 정보 추출
        const { width, height } = getDimensionsFromPage(page);

        // PDF 자체 회전값 보존 (사용자 회전과 합산해 렌더 회전으로 넘긴다)
        setPageBaseRotation(getPdfPageRotation(page));

        // 원본 비율 보존 (뷰어 크기에 맞춰 렌더 폭을 계산할 때 사용)
        if (width > 0 && height > 0) {
            setPageAspect(width / height);
        }

        // 가로/세로 방향 결정
        const orientation = width > height ? "landscape" : "portrait";
        setPdfOrientation(orientation);
    };

    // 페이지 객체에서 실제 치수 추출 (회전 값 반영)
    const getDimensionsFromPage = (page: any) => {
        let width = page?.width || 0;
        let height = page?.height || 0;

        // 페이지의 기본 회전값 가져오기
        const pdfRotate = getPdfPageRotation(page);

        // getViewport 함수가 있는 경우 해당 함수를 통해 정확한 viewport 치수 가져오기
        try {
            if (typeof page?.getViewport === "function") {
                const viewport = page.getViewport({ scale: 1, rotation: pdfRotate });
                width = viewport.width;
                height = viewport.height;
            }
        } catch (e) {
            console.warn("[FileViewer] getViewport 실패 - 기본 width/height로 대체", e);
        }

        return { width, height };
    };

    const goToPrevPage = useCallback(() => {
        setPageNumber((prev) => Math.max(prev - 1, 1));
    }, []);

    const goToNextPage = useCallback(() => {
        setPageNumber((prev) => Math.min(prev + 1, numPages || 1));
    }, [numPages]);

    // PDF Document options를 memoize하여 불필요한 리렌더링 방지
    const pdfOptions = useMemo(
        () => ({
            cMapUrl: `${pdfAssetBase}/cmaps/`, // CJK(한글) 폰트 매핑
            cMapPacked: true,
            standardFontDataUrl: `${pdfAssetBase}/standard_fonts/`, // 폰트 미내장 PDF 용
            wasmUrl: `${pdfAssetBase}/wasm/`, // JPEG2000/JBIG2 이미지 디코더(pdfjs 5.x)
            // 그릴 쪽에 필요한 부분만 받는다(0.2.44) — 뒤에서 파일 전체를 마저 받으며 첫 쪽과 대역을 다투지 않게.
            disableAutoFetch: true,
            // 처음 요청으로 파일 전체를 흘려 받지 않는다 — 서버가 부분 받기(Accept-Ranges)를 하면 첫 요청은 머리만 보고 끊고 필요한 구간만 받는다(크롬 내장 뷰어와 같다).
            // 부분 받기를 못 하는 주소 · blob 은 pdf.js 가 알아서 통째로 받는다.
            disableStream: true,
            ...(pdfPassword && { password: pdfPassword }),
        }),
        [pdfAssetBase, pdfPassword]
    );

    // 암호 걸린 PDF — react-pdf 기본 동작은 브라우저 prompt 인데, 취소하면 빈 암호로 다시 시도해 끝없이 되묻는다.
    // 그래서 암호를 직접 받는다: 문서를 내리고 입력 칸을 보인 뒤, 받은 암호를 options 에 실어 다시 연다.
    const handlePdfPassword = useCallback((_callback: (password: string | null) => void, reason: number) => {
        setPdfPassword("");
        setPdfPasswordAsk(reason === 2 ? "wrong" : "need"); // 2 = pdfjs PasswordResponses.INCORRECT_PASSWORD
        setLoading(false); // 주소로 여는 PDF 는 문서가 열릴 때 로딩을 걷는데, 암호를 물으면 거기까지 못 간다(0.2.44)
    }, []);
    const submitPdfPassword = () => {
        if (!pdfPasswordInput) return;
        setPdfPassword(pdfPasswordInput);
        setPdfPasswordInput("");
        setPdfPasswordAsk("");
    };

    // PDF.js worker 설정 — 설치된 pdfjs-dist 와 동일 버전의 로컬 worker 를 사용한다(setup-pdfjs 스크립트가 복사).
    useEffect(() => {
        if (typeof window === "undefined") return;
        pdfjs.GlobalWorkerOptions.workerSrc = `${pdfAssetBase}/pdf.worker.min.mjs`;
    }, [pdfAssetBase]);

    // 다중 파일 이전/다음(← →) — PDF 는 화살표가 페이지 이동이라 제외한다.
    useEffect(() => {
        if (!open || fileList.length <= 1) return;
        if (resolveFileType(file?.name || "", detectedMime) === "pdf") return;
        const handleNavKey = (event: KeyboardEvent) => {
            if (event.key === "ArrowLeft") {
                event.preventDefault();
                moveToFile(fileIndex - 1);
            } else if (event.key === "ArrowRight") {
                event.preventDefault();
                moveToFile(fileIndex + 1);
            }
        };
        document.addEventListener("keydown", handleNavKey);
        return () => document.removeEventListener("keydown", handleNavKey);
    }, [open, fileList.length, file?.name, detectedMime, moveToFile, fileIndex]);

    /**
     * 다음 · 이전 — PDF 는 쪽을 먼저 넘기고 끝 쪽에서 파일을 넘긴다, 그 밖은 파일을 넘긴다(0.2.27).
     * 스와이프 · 떠 있는 화살표(chrome="floating")가 함께 쓴다. 넘길 곳이 없으면 아무 일도 안 한다.
     */
    const isPdfNow = resolveFileType(file?.name || "", detectedMime) === "pdf";
    const goNext = useCallback(() => {
        if (isPdfNow && numPages && pageNumber < numPages) return goToNextPage();
        if (fileList.length > 1 && fileIndex < fileList.length - 1) moveToFile(fileIndex + 1);
    }, [isPdfNow, numPages, pageNumber, goToNextPage, fileList.length, fileIndex, moveToFile]);
    const goPrev = useCallback(() => {
        if (isPdfNow && numPages && pageNumber > 1) return goToPrevPage();
        if (fileList.length > 1 && fileIndex > 0) moveToFile(fileIndex - 1);
    }, [isPdfNow, numPages, pageNumber, goToPrevPage, fileList.length, fileIndex, moveToFile]);

    // 좌우 스와이프(터치) — 사진 · 그 밖은 파일, PDF 는 쪽(끝 쪽에서 파일). 0.2.27 에서 PDF 를 넣었다(그 전엔 PDF 를 뺐다).
    // 확대 중(scale>1)에는 패닝과 겹치므로 끈다. 두 손가락이 한 번이라도 닿은 동작(핀치)은 손가락을 다 뗄 때까지 넘기지 않는다 —
    // 핀치를 끝내며 한 손가락이 옆으로 크게 움직여 파일이 넘어가던 것을 막는다.
    // 0.2.52 — 파일을 넘길 때(PDF 쪽 넘김은 빼고) 본문이 손가락을 따라오고, 놓으면 빠지거나 제자리로 돌아간다.
    useEffect(() => {
        if (!open || !swipe) return;
        if (!isPdfNow && fileList.length <= 1) return;
        if (scale > 1) return;
        let startX = 0;
        let startY = 0;
        let multi = false;
        let dragging = false; // 가로로 끄는 중(본문이 손가락을 따라온다)
        let lastX = 0; // 놓기 직전 움직임 — 짧고 빠르게 튕겨 민 것도 넘기려고 속도를 본다
        let lastT = 0;
        let velocity = 0; // px/ms(왼쪽이 음수)
        let decided = false; // 가로 · 세로를 정했는가
        const followable = !isPdfNow && !reduceMotion; // 파일 넘김만 따라오게 한다 — PDF 는 쪽이 넘어가 층을 옮기면 안 된다
        const canPrevFile = fileIndex > 0;
        const canNextFile = fileIndex < fileList.length - 1;
        const setX = (x: number, transition: string) => {
            const el = slideRef.current;
            if (!el) return;
            el.style.transition = transition;
            el.style.transform = x ? `translateX(${x}px)` : "";
        };
        const handleTouchStart = (event: TouchEvent) => {
            if (event.touches.length > 1) {
                multi = true;
                if (dragging) setX(0, "transform 0.2s ease-out");
                dragging = false;
                return;
            }
            multi = false;
            dragging = false;
            decided = false;
            startX = event.touches[0]?.clientX ?? 0;
            startY = event.touches[0]?.clientY ?? 0;
            lastX = startX;
            lastT = event.timeStamp;
            velocity = 0;
        };
        const handleTouchMove = (event: TouchEvent) => {
            if (!followable || multi || event.touches.length !== 1) return;
            const x = event.touches[0]?.clientX ?? 0;
            const dx = x - startX;
            const dy = (event.touches[0]?.clientY ?? 0) - startY;
            const dt = event.timeStamp - lastT;
            if (dt > 0) velocity = 0.8 * ((x - lastX) / dt) + 0.2 * velocity;
            lastX = x;
            lastT = event.timeStamp;
            if (!decided) {
                if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
                decided = true;
                dragging = Math.abs(dx) > Math.abs(dy);
            }
            if (!dragging) return;
            // 넘길 파일이 없는 쪽으로는 덜 따라온다(끝이라는 느낌)
            const blocked = (dx > 0 && !canPrevFile) || (dx < 0 && !canNextFile);
            setX(blocked ? dx * 0.3 : dx, "none");
        };
        const handleTouchEnd = (event: TouchEvent) => {
            if (event.touches.length > 0) return; // 아직 손가락이 남아 있다
            if (multi) {
                multi = false;
                return;
            }
            const deltaX = (event.changedTouches[0]?.clientX ?? 0) - startX;
            const deltaY = (event.changedTouches[0]?.clientY ?? 0) - startY;
            const wasDragging = dragging;
            dragging = false;
            const horizontal = Math.abs(deltaY) <= Math.abs(deltaX);
            const pass = Math.abs(deltaX) >= 60 && horizontal;
            // 짧게 튕겨 민 것(20px 넘게, 같은 쪽으로 빠르게) — 끌던 중이면 넘긴다. 손을 멈췄다 떼면(80ms 넘게) 속도는 없는 셈이다
            const recent = event.timeStamp - lastT < 80;
            const flick = wasDragging && recent && horizontal && Math.abs(deltaX) >= 20 && Math.abs(velocity) >= 0.35 && Math.sign(velocity) === Math.sign(deltaX);
            if (!wasDragging) {
                if (!pass) return;
                if (deltaX < 0) goNext();
                else goPrev();
                return;
            }
            const go = (pass || flick) && (deltaX < 0 ? canNextFile : canPrevFile);
            const el = slideRef.current;
            if (!go || !el) {
                setX(0, "transform 0.22s ease-out");
                return;
            }
            // 지금 파일을 민 쪽으로 빼낸 뒤 넘긴다 — 새 파일은 반대쪽에서 들어온다(위 useLayoutEffect)
            const out = deltaX < 0 ? -el.clientWidth : el.clientWidth;
            setX(out, "transform 0.16s ease-in");
            window.setTimeout(() => (deltaX < 0 ? goNext() : goPrev()), 150);
        };
        document.addEventListener("touchstart", handleTouchStart, { passive: true });
        document.addEventListener("touchmove", handleTouchMove, { passive: true });
        document.addEventListener("touchend", handleTouchEnd, { passive: true });
        return () => {
            document.removeEventListener("touchstart", handleTouchStart);
            document.removeEventListener("touchmove", handleTouchMove);
            document.removeEventListener("touchend", handleTouchEnd);
        };
    }, [open, swipe, isPdfNow, fileList.length, fileIndex, scale, goNext, goPrev, reduceMotion]);

    // 키보드 이벤트 핸들러 (PDF 페이지 이동용)
    useEffect(() => {
        if (!open || resolveFileType(file?.name || "", detectedMime) !== "pdf") return;

        const handleKeyDown = (event: KeyboardEvent) => {
            switch (event.key) {
                case "ArrowLeft":
                case "ArrowUp":
                    event.preventDefault();
                    goToPrevPage();
                    break;
                case "ArrowRight":
                case "ArrowDown":
                    event.preventDefault();
                    goToNextPage();
                    break;
                case "Home":
                    event.preventDefault();
                    setPageNumber(1);
                    break;
                case "End":
                    event.preventDefault();
                    if (numPages) setPageNumber(numPages);
                    break;
            }
        };

        // 휠 이벤트 핸들러 (PDF 페이지 이동용)
        const handleWheel = (event: WheelEvent) => {
            // Ctrl 키가 눌려있으면 확대/축소를 위해 휠 이벤트를 그대로 두기
            if (event.ctrlKey) return;

            // 휠 델타값이 일정 임계값을 넘을 때만 페이지 이동
            if (Math.abs(event.deltaY) > 50) {
                event.preventDefault();
                if (event.deltaY > 0) {
                    // 아래로 스크롤 - 다음 페이지
                    goToNextPage();
                } else {
                    // 위로 스크롤 - 이전 페이지
                    goToPrevPage();
                }
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        document.addEventListener("wheel", handleWheel, { passive: false });

        return () => {
            document.removeEventListener("keydown", handleKeyDown);
            document.removeEventListener("wheel", handleWheel);
        };
    }, [open, file, detectedMime, goToPrevPage, goToNextPage, numPages]);

    // 페이지 변경 시 사이드바 스크롤 위치 업데이트
    useEffect(() => {
        // PDF가 아니거나 페이지 정보가 없는 경우 실행하지 않음
        if (!numPages || !open || resolveFileType(file?.name || "", detectedMime) !== "pdf") return;

        // 첫 페이지로 이동한 경우 - 사이드바를 맨 위로 스크롤
        if (pageNumber === 1 && sidebarRef.current) {
            sidebarRef.current.scrollTo({ top: 0, behavior: "smooth" });
            return;
        }

        // 다른 페이지로 이동한 경우 - 해당 페이지 썸네일과 번호가 모두 보이도록 스크롤
        const thumbnailContainer = thumbnailRefs.current[pageNumber - 1];
        if (thumbnailContainer) {
            thumbnailContainer.scrollIntoView({
                block: "nearest",
                inline: "nearest",
                behavior: "smooth",
            });
        }
    }, [open, file, detectedMime, numPages, pageNumber]);

    // 로딩 상태 관리 — 표시를 잠깐(180ms) 늦춰, 다중 파일에서 이미지를 빠르게 넘길 때
    // 전체 화면 로딩이 이전 이미지를 덮으며 번쩍이지 않게 한다(그 안에 로드가 끝나면 아예 안 보인다).
    // 닫혀 있을 때는 켜지 않는다(0.2.50) — 닫힌 채 마운트하면 loading 첫 값(true)으로 표시가 켜졌는데, 닫힌 동안은 로딩 막대가
    // 그려지지 않아 끄는 쪽(onComplete)이 불리지 않았고, 열어도 표시가 남아 본문(PDF Document)을 영영 그리지 않았다.
    useEffect(() => {
        if (loading && open) {
            const timer = window.setTimeout(() => setShowLoading(true), 180);
            return () => window.clearTimeout(timer);
        }
        // 로딩이 끝난 뒤의 showLoading 해제는 Loading 컴포넌트 onComplete 가 처리한다.
    }, [loading, open]);

    // 파일 미리보기용 URL 생성
    const generateFileUrl = async () => {
        if (!file) return;

        setLoading(true);
        setShowLoading(false); // 앞에서 남은 표시를 걷는다 — 이번 로드가 길면 위 효과가 다시 켠다
        setError("");
        setPdfPassword("");
        setPdfPasswordAsk("");
        setPdfPasswordInput("");
        setDetectedMime(""); // MIME 폴백 초기화
        setTextContent(""); // 텍스트 내용 초기화
        setHtmlContent(""); // HTML 내용 초기화
        setSpreadsheetData([]); // 스프레드시트 데이터 초기화
        setStyledBook(null);
        setCadBlob(null);

        // PDF 는 주소를 PDF 처리기에 바로 넘긴다(0.2.44) — 크롬처럼 필요한 부분만(Range) 받아 첫 쪽을 먼저 그린다.
        // 전에는 파일을 끝까지 다 받은 뒤에 열어, 쪽이 많은(큰) 파일일수록 첫 쪽이 늦었다. 받기 · 인쇄는 그때 따로 받는다(loadedBlobRef 없음).
        // 전체 로딩 표시는 바로 걷는다 — 그 표시가 떠 있는 동안은 본문(Document)을 그리지 않아 문서를 열 수 없다. 여는 동안은 본문 자리의 돌아가는 표시(Document loading)가 맡는다.
        if (!file.blob && !loadFile && file.url && getFileType(file.name) === "pdf") {
            loadedBlobRef.current = null;
            setDetectedMime("application/pdf");
            setFileUrl(file.url);
            setLoading(false);
            return;
        }

        let converting = false;
        try {
            // 모든 파일을 blob 으로 처리한다 (react-pdf 는 blob URL 지원).
            const blob = await resolveFileBlob(file);
            loadedBlobRef.current = blob; // 다운로드 기본 동작에서 재사용(변환본이 아니라 원본을 내려받는다)
            if (convertOffice && getFileType(file.name) === "office") {
                // 오피스·한글 문서는 브라우저가 못 그린다 — 소비처가 PDF 로 바꿔 주면 PDF 로 본다(0.2.12).
                converting = true;
                const pdf = await convertOffice(blob, file);
                setFileUrl(URL.createObjectURL(pdf));
                setDetectedMime(CONVERTED_PDF_MIME);
            } else {
                await applyBlobPreview(blob, file.name);
            }
        } catch (error) {
            console.error("파일 로드 오류:", error);
            setError(converting ? t.previewFailed : t.loadFailed);
        } finally {
            setLoading(false);
        }
    };

    // 파일 다운로드 (onDownload 지정 시 그 동작으로 대체, 기본은 로드된 blob 앵커 저장)
    const handleDownload = async () => {
        if (!file) return;

        try {
            if (onDownload) {
                await onDownload(file);
                return;
            }

            // 미리보기로 이미 로드한 blob 이 있으면 재요청 없이 그대로 저장한다.
            const blob = loadedBlobRef.current ?? (await resolveFileBlob(file));
            saveBlobAsFile(blob, file.name);
        } catch (error) {
            console.error("파일 다운로드 오류:", error);
        }
    };

    /**
     * 인쇄(0.2.32) — 화면에 띄운 미리보기를 숨은 iframe 에 넣고 그 창의 인쇄를 부른다(뷰어 · 화면 틀이 같이 찍히지 않게).
     * PDF(오피스 문서는 바꾼 PDF)는 그대로, 이미지는 종이에 맞춰, HTML · 글은 내용 그대로 찍는다. 표(엑셀) · 압축 등은 아이콘을 숨긴다.
     */
    const printType = file ? resolveFileType(file.name, detectedMime) : "";
    const canPrint = Boolean(fileUrl) && !error && ["pdf", "image", "html", "text", "code"].includes(printType);
    const [printing, setPrinting] = useState(false);
    /**
     * PDF 인쇄(0.2.53) — 뷰어가 이미 연 문서(pdf.js)를 쪽마다 그림으로 그려 이 창 그대로 찍는다(인쇄 때만 그림 묶음만 보이게).
     * 전에는 숨은 iframe 에 PDF 를 넣고 그 창을 찍었는데, PC 앱(Tauri · WebView2)은 PDF 를 담은 iframe 을
     * frame-ancestors 'none' 으로 막아 인쇄 단추가 아무 일도 하지 않았다(2026-12-29 업무함 PC 앱 보고). 브라우저 PDF 뷰어를 거치지 않으니 어디서나 같다.
     */
    const printPdfDocument = async (doc: PdfDocument) => {
        const marker = "data-file-viewer-print";
        const urls: string[] = [];
        const root = document.createElement("div");
        root.setAttribute(marker, "");
        const style = document.createElement("style");
        style.textContent =
            `@media screen{[${marker}]{display:none!important}}` +
            `@media print{@page{margin:0}html,body{margin:0!important;padding:0!important;background:#fff!important}` +
            `body>*:not([${marker}]){display:none!important}[${marker}]{display:block!important}` +
            `[${marker}] img{display:block;width:100%;height:100vh;object-fit:contain;break-inside:avoid;break-after:page;page-break-after:always}` +
            `[${marker}] img:last-child{break-after:auto;page-break-after:auto}}`;
        const cleanup = () => {
            window.removeEventListener("afterprint", cleanup);
            root.remove();
            style.remove();
            urls.forEach((url) => URL.revokeObjectURL(url));
            urls.length = 0;
        };
        try {
            for (let n = 1; n <= doc.numPages; n += 1) {
                const page = await doc.getPage(n);
                // 2배(약 144dpi) — 종이에서 글자가 흐려 보이지 않을 만큼, 쪽이 많아도 메모리가 넘치지 않을 만큼.
                const viewport = page.getViewport({ scale: 2 });
                const canvas = document.createElement("canvas");
                canvas.width = Math.floor(viewport.width);
                canvas.height = Math.floor(viewport.height);
                const context = canvas.getContext("2d");
                if (!context) throw new Error("canvas");
                context.fillStyle = "#fff";
                context.fillRect(0, 0, canvas.width, canvas.height);
                await page.render({ canvasContext: context, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
                const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
                canvas.width = 0;
                canvas.height = 0;
                if (!blob) throw new Error("canvas");
                const url = URL.createObjectURL(blob);
                urls.push(url);
                const img = new Image();
                img.src = url;
                await img.decode().catch(() => undefined);
                root.appendChild(img);
            }
            document.head.appendChild(style);
            document.body.appendChild(root);
            // 인쇄 창을 닫으면 걷는다. afterprint 를 못 받는 브라우저를 위해 1분 뒤에도 걷는다.
            window.addEventListener("afterprint", cleanup);
            window.setTimeout(cleanup, 60_000);
            window.print();
        } catch (error) {
            console.error("인쇄 오류:", error);
            cleanup();
        }
    };
    const handlePrint = () => {
        if (!canPrint || printing) return;
        const pdfDocument = pdfDocRef.current;
        if (printType === "pdf" && pdfDocument) {
            setPrinting(true);
            void printPdfDocument(pdfDocument).finally(() => setPrinting(false));
            return;
        }
        const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const iframe = document.createElement("iframe");
        iframe.setAttribute("aria-hidden", "true");
        iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
        if (printType === "pdf") {
            iframe.src = fileUrl;
        } else if (printType === "image") {
            iframe.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:10mm}html,body{margin:0;height:100%}img{display:block;max-width:100%;max-height:100vh;margin:0 auto;object-fit:contain}</style></head><body><img src="${fileUrl}"></body></html>`;
        } else if (printType === "html") {
            iframe.srcdoc = htmlContent;
        } else {
            iframe.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:15mm}body{margin:0}pre{white-space:pre-wrap;word-break:break-word;font:10pt/1.5 monospace}</style></head><body><pre>${escapeHtml(textContent)}</pre></body></html>`;
        }
        iframe.onload = () => {
            const win = iframe.contentWindow;
            if (!win) return;
            window.setTimeout(() => iframe.isConnected && iframe.remove(), 60_000);
            // 인쇄 창을 닫은 뒤 걷는다 — 바로 지우면 일부 브라우저가 빈 종이를 찍는다. 못 받는 브라우저를 위해 1분 뒤에도 걷는다.
            // 틀이 막혀(다른 출처 오류 화면) 창에 손댈 수 없으면 오류만 남기고 걷는다 — 전에는 여기서 예외가 나 인쇄 없이 멈췄다.
            const cleanup = () => window.setTimeout(() => iframe.remove(), 0);
            try {
                win.addEventListener("afterprint", cleanup);
            } catch (error) {
                console.error("인쇄 오류:", error);
                cleanup();
                return;
            }
            // PDF 는 브라우저 PDF 뷰어가 문서를 다 그린 뒤 찍어야 빈 장이 나오지 않는다.
            window.setTimeout(() => {
                try {
                    win.focus();
                    win.print();
                } catch (error) {
                    console.error("인쇄 오류:", error);
                }
            }, printType === "pdf" ? 400 : 0);
        };
        document.body.appendChild(iframe);
    };

    /**
     * 공유(0.2.8) — onShare 가 있으면 그것, 없으면 기기 공유 창(Web Share API)에 파일을 싣는다.
     * 파일 공유를 못 하는 환경(데스크톱 일부·안드로이드 WebView)에서는 버튼 자체를 숨긴다 — 눌러도 아무 일이 없는 버튼을 두지 않는다.
     * 미리보기로 이미 받은 blob 을 쓴다 — 공유 창은 사용자 제스처 안에서 곧바로 열어야 해서 다시 받느라 기다리면 막힌다.
     */
    const canNativeShareFiles =
        typeof navigator !== "undefined" && typeof navigator.share === "function" && typeof navigator.canShare === "function";
    const canShare = Boolean(onShare) || canNativeShareFiles;
    const handleShare = async () => {
        if (!file) return;
        try {
            if (onShare) {
                await onShare(file);
                return;
            }
            const blob = loadedBlobRef.current ?? (await resolveFileBlob(file));
            const type = blob.type || (typeof file.mimeType === "string" ? file.mimeType : "") || "application/octet-stream";
            const shareFile = new File([blob], file.name, { type });
            if (navigator.canShare({ files: [shareFile] })) {
                await navigator.share({ files: [shareFile], title: file.name });
            } else {
                console.warn("이 기기는 이 파일 형식의 공유를 지원하지 않습니다.");
            }
        } catch (error) {
            // 사용자가 공유 창을 그냥 닫은 것도 AbortError 로 온다 — 알릴 일이 아니다.
            if ((error as { name?: string } | null)?.name === "AbortError") return;
            console.error("파일 공유 오류:", error);
        }
    };

    // 줌 인
    const handleZoomIn = () => {
        const fileType = file ? resolveFileType(file.name, detectedMime) : "";
        if (fileType === "text" || fileType === "html" || fileType === "code" || fileType === "spreadsheet") {
            setTextFontSize((prev) => Math.min(prev + 2, 24)); // 텍스트, HTML, 코드, 스프레드시트는 폰트 크기 조정
        } else if (fileType === "pdf") {
            setScale((prev) => Math.min(prev + 0.25, PDF_MAX_SCALE));
        } else {
            setScale((prev) => Math.min(prev + 0.25, IMAGE_MAX_SCALE)); // 이미지는 scale로 조정
        }
    };

    // 줌 아웃
    const handleZoomOut = () => {
        const fileType = file ? resolveFileType(file.name, detectedMime) : "";
        if (fileType === "text" || fileType === "html" || fileType === "code" || fileType === "spreadsheet") {
            setTextFontSize((prev) => Math.max(prev - 2, 10)); // 텍스트, HTML, 코드, 스프레드시트는 폰트 크기 조정
        } else if (fileType === "pdf") {
            setScale((prev) => Math.max(prev - 0.25, PDF_MIN_SCALE));
        } else {
            setScale((prev) => Math.max(prev - 0.25, 0.25)); // 이미지는 scale로 조정
        }
    };

    // 제스처 중 눌린 포인터(pointerId→좌표) — 이미지/PDF 뷰포트가 공유한다(동시에 열리지 않는다).
    // 두 개가 눌리면 시작 거리·시작 배율을 기준으로 현재 거리 비율만큼 배율을 갱신한다(핀치 줌).
    const pinchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

    const clampScale = (v: number) => Math.min(Math.max(v, 0.25), IMAGE_MAX_SCALE); // 이미지 배율 범위(버튼 줌과 동일)
    const clampPdfScale = (v: number) => Math.min(Math.max(v, PDF_MIN_SCALE), PDF_MAX_SCALE);

    // ── 이미지 확대/이동 ─────────────────────────────────────────────────────────────
    // SvgZoomViewer 와 같은 방식: 뷰포트는 overflow:hidden 이고 변환(배율·이동·회전)을 img 의
    // DOM style 에 직접 기록한다. 이전에는 scale 만 걸고 컨테이너 스크롤(overflow:auto)에 기댔는데,
    // transform 은 레이아웃 크기를 바꾸지 않아 스크롤 영역이 생기지 않았다 — 그래서 모바일에서
    // 확대는 되는데 좌우로 밀 수가 없었다. 핀치는 두 손가락 중점을 고정하는 초점 줌이다.
    const imageViewportRef = useRef<HTMLDivElement | null>(null);
    const imageContentRef = useRef<HTMLImageElement | null>(null);
    const imageViewRef = useRef({ scale: 1, tx: 0, ty: 0, rotation: 0 });
    const imageFrameRef = useRef(0); // 예약된 rAF id(0=없음) — pointermove 를 프레임당 1회로 스로틀
    const imagePanRef = useRef<{ startX: number; startY: number; baseTx: number; baseTy: number } | null>(null);
    const imagePinchRef = useRef<{
        startDist: number; // 시작 시 두 포인터 거리
        baseScale: number; // 시작 시 배율
        baseTx: number;
        baseTy: number;
        startMidX: number; // 시작 시 두 포인터 중점
        startMidY: number;
        centerX: number; // 뷰포트 중심 — transformOrigin(콘텐츠 중심) 기준 보정용
        centerY: number;
    } | null>(null);

    /** 이동(tx,ty)을 이미지가 화면 밖으로 완전히 벗어나지 않도록 제한한다(최소 IMAGE_MIN_VISIBLE_PX 는 남긴다). */
    const clampImageTranslate = useCallback((viewScale: number, tx: number, ty: number, rot: number) => {
        const viewport = imageViewportRef.current;
        const content = imageContentRef.current;
        if (!viewport || !content) return { tx, ty };
        // transform 은 offset 크기에 영향을 주지 않으므로 offsetWidth/Height 는 배율·회전 전의 레이아웃 크기다.
        let baseW = content.offsetWidth;
        let baseH = content.offsetHeight;
        const quarter = ((Math.round(rot / 90) % 4) + 4) % 4;
        if (quarter === 1 || quarter === 3) {
            const swap = baseW;
            baseW = baseH;
            baseH = swap;
        }
        const scaledW = baseW * viewScale;
        const scaledH = baseH * viewScale;
        // 뷰포트를 넘치는 축만 이동 허용 — 들어맞는 축은 가운데 고정(0).
        const maxTx = scaledW > viewport.clientWidth ? (scaledW + viewport.clientWidth) / 2 - IMAGE_MIN_VISIBLE_PX : 0;
        const maxTy =
            scaledH > viewport.clientHeight ? (scaledH + viewport.clientHeight) / 2 - IMAGE_MIN_VISIBLE_PX : 0;
        return {
            tx: Math.min(maxTx, Math.max(-maxTx, tx)),
            ty: Math.min(maxTy, Math.max(-maxTy, ty)),
        };
    }, []);

    /** 현재 배율·회전에서 이미지가 뷰포트를 넘쳐 이동(팬)이 필요한지 판단한다. */
    const isImagePannable = useCallback((viewScale: number, rot: number): boolean => {
        const viewport = imageViewportRef.current;
        const content = imageContentRef.current;
        if (!viewport || !content) return viewScale > 1;
        const quarter = ((Math.round(rot / 90) % 4) + 4) % 4;
        const swapped = quarter === 1 || quarter === 3;
        const baseW = swapped ? content.offsetHeight : content.offsetWidth;
        const baseH = swapped ? content.offsetWidth : content.offsetHeight;
        return baseW * viewScale > viewport.clientWidth + 1 || baseH * viewScale > viewport.clientHeight + 1;
    }, []);

    /** 현재 imageViewRef 값을 img 의 DOM style 에 반영한다.(smooth=버튼 조작의 부드러운 전환) */
    const applyImageView = useCallback((smooth: boolean) => {
        const el = imageContentRef.current;
        if (!el) return;
        const { scale: viewScale, tx, ty, rotation: rot } = imageViewRef.current;
        // 제자리(확대·이동·회전 없음)에서는 변환을 아예 걸지 않는다(0.2.16).
        // 변환이 걸린 사진은 브라우저가 따로 떼어 낸 층에 조각조각 그리는데, 사진을 막 연 직후에는 아직 다 풀리지 않은 사진의
        // 왼쪽 위 조각부터 그려졌다 지워지며 썸네일만 한 크기로 깜박였다(폰에서). 열자마자 "부드러운 전환" 을 거는 것도 같은 층을 만든다 —
        // 이미 제자리면 전환도 걸지 않는다.
        const identity = viewScale === 1 && tx === 0 && ty === 0 && rot % 360 === 0;
        const resting = !el.style.transform || el.style.transform === "none";
        if (identity && resting) {
            el.style.transition = "none";
            return;
        }
        el.style.transition = smooth ? "transform 0.25s ease" : "none";
        el.style.transform = identity ? "none" : `translate(${tx}px, ${ty}px) scale(${viewScale}) rotate(${rot}deg)`;
    }, []);

    /** 이동값을 클램프한 뒤 다음 프레임에 1회 반영한다.(연속 pointermove 스로틀) */
    const scheduleImageApply = useCallback(() => {
        const view = imageViewRef.current;
        const clamped = clampImageTranslate(view.scale, view.tx, view.ty, view.rotation);
        view.tx = clamped.tx;
        view.ty = clamped.ty;
        if (imageFrameRef.current) return;
        imageFrameRef.current = requestAnimationFrame(() => {
            imageFrameRef.current = 0;
            applyImageView(false);
        });
    }, [applyImageView, clampImageTranslate]);

    /**
     * 손가락 제스처(핀치 · 끌기) 동안만 사진을 GPU 층으로 고정한다(0.2.30 — 핀치 중 버벅임).
     * 고정하지 않으면 배율이 바뀌는 프레임마다 브라우저가 사진을 그 배율로 다시 그린다(10배면 화면 몇십 장 크기) — 이것이 핀치가 끊기던 원인이다.
     * 고정하면 이미 그린 그림을 늘리기만 해서 매 프레임이 가볍다. 대신 늘린 만큼 흐려지므로 손을 다 떼면 풀어 지금 배율로 한 번 선명하게 다시 그린다.
     */
    const setImageGestureLayer = useCallback((on: boolean) => {
        const el = imageContentRef.current;
        if (!el) return;
        el.style.willChange = on ? "transform" : "";
    }, []);

    /** 이미지 제스처 상태를 비운다(닫기·파일 전환·화면맞추기). */
    const resetImageGesture = useCallback(() => {
        if (imageFrameRef.current) {
            cancelAnimationFrame(imageFrameRef.current);
            imageFrameRef.current = 0;
        }
        pinchPointersRef.current.clear();
        imagePanRef.current = null;
        setImageGestureLayer(false);
        imagePinchRef.current = null;
    }, [setImageGestureLayer]);

    /** 이미지 엘리먼트 연결 — 새로 마운트될 때(파일 전환) 변환을 초기 상태로 되돌린다. */
    const attachImageContent = useCallback(
        (el: HTMLImageElement | null) => {
            imageContentRef.current = el;
            if (el) {
                imageViewRef.current = { scale: 1, tx: 0, ty: 0, rotation: 0 };
                applyImageView(false);
            }
        },
        [applyImageView]
    );

    // 툴바(+/−·회전·화면맞추기)의 scale/rotation 을 변환값에 반영한다 — 변환의 단일 기록자는 applyImageView 다.
    useEffect(() => {
        if (resolveFileType(file?.name || "", detectedMime) !== "image") return;
        const view = imageViewRef.current;
        view.scale = scale;
        view.rotation = rotation;
        const clamped = clampImageTranslate(view.scale, view.tx, view.ty, view.rotation);
        view.tx = clamped.tx;
        view.ty = clamped.ty;
        applyImageView(true);
    }, [scale, rotation, file, detectedMime, fileUrl, applyImageView, clampImageTranslate]);

    /*
     * Ctrl(⌘)+휠 확대 · 축소(0.2.40) — 사진은 커서 자리를 기준으로 키우고(가리킨 곳이 그 자리에 남는다), PDF 는 배율만 바꾼다.
     * 막지 않으면 브라우저가 화면 전체를 확대해 뷰어 틀까지 커졌다. 노트북 터치패드의 두 손가락 확대도 ctrlKey 휠로 온다(작은 델타).
     */
    useEffect(() => {
        if (!open) return;
        const type = resolveFileType(file?.name || "", detectedMime);
        if (type !== "image" && type !== "pdf") return;
        const onWheel = (event: WheelEvent) => {
            if (!event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            // 휠 한 칸(약 100) ≈ 1.16배 — 터치패드의 작은 델타는 그만큼 조금씩.
            const factor = Math.exp(-event.deltaY * 0.0015);
            if (type === "pdf") {
                setScale((prev) => clampPdfScale(prev * factor));
                return;
            }
            const view = imageViewRef.current;
            const next = clampScale(view.scale * factor);
            if (next === view.scale) return;
            const viewport = imageViewportRef.current;
            if (viewport) {
                // 변환은 translate(t) scale(s) 이고 기준점은 가운데다 — 커서 자리 p 가 그대로 남도록 t' = p - (s'/s)(p - t).
                const rect = viewport.getBoundingClientRect();
                const px = event.clientX - (rect.left + rect.width / 2);
                const py = event.clientY - (rect.top + rect.height / 2);
                const ratio = next / view.scale;
                view.tx = px - ratio * (px - view.tx);
                view.ty = py - ratio * (py - view.ty);
            }
            view.scale = next;
            // 툴바 배율과 같은 값으로 맞춘다 — 위 효과가 이동 범위를 다시 잡아 그린다.
            setScale(next);
        };
        window.addEventListener("wheel", onWheel, { passive: false, capture: true });
        return () => window.removeEventListener("wheel", onWheel, { capture: true });
        // clampScale · clampPdfScale 은 고정 범위 함수다.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, file, detectedMime]);

    // 언마운트 시 예약된 이미지 프레임을 정리한다.
    useEffect(
        () => () => {
            if (imageFrameRef.current) cancelAnimationFrame(imageFrameRef.current);
        },
        []
    );

    // 포인터 다운 — 1개(넘칠 때 팬) / 2개(핀치 줌). 마우스·터치를 Pointer 하나로 함께 처리한다.
    const handleImagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        // 포인터가 밖으로 나가도 move/up 을 계속 받는다(드래그가 끊기지 않게).
        e.currentTarget.setPointerCapture?.(e.pointerId);
        pinchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pts = [...pinchPointersRef.current.values()];
        const view = imageViewRef.current;
        if (pts.length === 2) {
            imagePanRef.current = null;
            setImageGestureLayer(true);
            const rect = e.currentTarget.getBoundingClientRect();
            imagePinchRef.current = {
                startDist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
                baseScale: view.scale,
                baseTx: view.tx,
                baseTy: view.ty,
                startMidX: (pts[0].x + pts[1].x) / 2,
                startMidY: (pts[0].y + pts[1].y) / 2,
                centerX: rect.left + rect.width / 2,
                centerY: rect.top + rect.height / 2,
            };
        } else if (pts.length === 1 && isImagePannable(view.scale, view.rotation)) {
            imagePanRef.current = { startX: e.clientX, startY: e.clientY, baseTx: view.tx, baseTy: view.ty };
            setImageGestureLayer(true);
        }
    };

    const handleImagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!pinchPointersRef.current.has(e.pointerId)) return;
        pinchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const view = imageViewRef.current;
        const pinch = imagePinchRef.current;
        const pts = [...pinchPointersRef.current.values()];
        if (pinch && pts.length >= 2) {
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            const midX = (pts[0].x + pts[1].x) / 2;
            const midY = (pts[0].y + pts[1].y) / 2;
            const nextScale = clampScale((pinch.baseScale * dist) / pinch.startDist);
            // 초점 고정: 시작 중점(M0) 아래 있던 지점이 현재 중점(M1)을 계속 따라오게
            // t1 = M1 − C − ratio × (M0 − C − t0). C(뷰포트 중심)는 transformOrigin(콘텐츠 중심) 보정이다.
            const ratio = nextScale / pinch.baseScale;
            view.scale = nextScale;
            view.tx = midX - pinch.centerX - ratio * (pinch.startMidX - pinch.centerX - pinch.baseTx);
            view.ty = midY - pinch.centerY - ratio * (pinch.startMidY - pinch.centerY - pinch.baseTy);
            scheduleImageApply();
            return;
        }

        const pan = imagePanRef.current;
        if (pan && pts.length === 1) {
            view.tx = pan.baseTx + (e.clientX - pan.startX);
            view.ty = pan.baseTy + (e.clientY - pan.startY);
            scheduleImageApply();
        }
    };

    const handleImagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!pinchPointersRef.current.has(e.pointerId)) return;
        pinchPointersRef.current.delete(e.pointerId);
        // 캡처가 걸린 채 요소가 사라지면 이후 터치가 죽은 요소로 라우팅된다 — 명시적으로 놓아준다.
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture?.(e.pointerId);
        }
        const view = imageViewRef.current;
        if (pinchPointersRef.current.size < 2) {
            imagePinchRef.current = null;
            // 핀치로 바뀐 배율을 툴바(+/−·화면맞추기)와 공유하는 state 에 확정한다.
            if (Math.abs(view.scale - scale) > 0.001) setScale(view.scale);
        }
        if (pinchPointersRef.current.size === 0) {
            imagePanRef.current = null;
            setImageGestureLayer(false);
        } else if (pinchPointersRef.current.size === 1) {
            // 핀치에서 한 손가락만 남으면 그 손가락으로 팬을 이어간다.
            if (isImagePannable(view.scale, view.rotation)) {
                const remaining = [...pinchPointersRef.current.values()][0];
                imagePanRef.current = {
                    startX: remaining.x,
                    startY: remaining.y,
                    baseTx: view.tx,
                    baseTy: view.ty,
                };
            }
        }
    };

    /**
     * 열려 있는 이미지를 클립보드에 복사한다(Ctrl/⌘+C).
     * 클립보드 이미지는 사실상 PNG 만 통용되므로 PNG 가 아니면 canvas 로 변환해서 넣는다.
     */
    const handleCopyImage = useCallback(async () => {
        if (!fileUrl) return;
        try {
            const response = await fetch(fileUrl);
            const blob = await response.blob();
            const pngBlob = blob.type === "image/png" ? blob : await convertBlobToPng(blob);
            await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
            setCopyNotice(t.imageCopied);
        } catch (error) {
            console.error("이미지 복사 오류:", error);
            setCopyNotice(t.imageCopyFailed);
        }
    }, [fileUrl]);

    // 이미지 뷰어에서 Ctrl/⌘+C 로 이미지를 복사한다(입력 요소에 포커스가 있으면 기본 복사를 방해하지 않는다).
    useEffect(() => {
        if (!open || resolveFileType(file?.name || "", detectedMime) !== "image") return;

        const handleCopyKey = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "c") return;
            const target = event.target as HTMLElement | null;
            const tag = target?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) return;
            event.preventDefault();
            void handleCopyImage();
        };

        document.addEventListener("keydown", handleCopyKey);
        return () => document.removeEventListener("keydown", handleCopyKey);
    }, [open, file, detectedMime, handleCopyImage]);

    // PDF 핀치 줌 — SvgZoomViewer 와 같은 방식으로 처리한다.
    // PDF 는 배율이 바뀌면 canvas 를 그 해상도로 다시 렌더하므로(pdfRenderWidth) 매 move 마다 setScale
    // 하면 손가락을 못 따라온다. 핀치 중에는 React state 를 건드리지 않고 .react-pdf__Document 에
    // translate+scale 을 rAF 스로틀로 직접 기록하며, 이동(tx,ty)이 두 손가락 중점을 계속 따라가
    // 손가락 사이 지점이 화면에 고정된다(초점 줌). 손을 떼면 그때 한 번만 setScale 로 확정해 고해상도로
    // 다시 그리고, onRenderSuccess 에서 transform 을 걷어내는 프레임에 같은 지점이 같은 화면 위치에
    // 오도록 스크롤을 이어받는다.
    const pdfPinchRef = useRef<{
        startDist: number; // 시작 시 두 포인터 거리
        rectLeft: number; // 시작 시 Page 화면 좌상단(transform 없는 상태) — 초점 계산 기준
        rectTop: number;
        pageW: number; // 시작 시 Page 크기(transform 없는 상태) — 이동 클램프용
        pageH: number;
        viewerL: number; // 뷰어 화면 경계 — 이동 클램프용
        viewerT: number;
        viewerR: number;
        viewerB: number;
        startMidX: number; // 시작 시 두 포인터 중점
        startMidY: number;
        lastMidX: number; // 마지막 중점 — 확정 시 앵커로 쓴다
        lastMidY: number;
        k: number; // 현재 미리보기 배율(확정 배율 scale 대비 상대값)
        tx: number;
        ty: number;
    } | null>(null);
    const pdfPinchFrameRef = useRef(0); // 예약된 rAF id(0=없음)
    // rAF 로 실제 화면에 칠해진(=사용자가 보고 있는) 핀치 상태. 확정(앵커·스냅샷)은 반드시 이 값
    // 기준이어야 한다 — 아직 안 칠해진 마지막 move 로 확정하면 그 차이만큼 화면이 '톡' 튄다
    // (특히 축소는 손을 떼는 순간까지 이동이 커서 티가 난다).
    const pdfPinchAppliedRef = useRef<{ k: number; tx: number; ty: number; midX: number; midY: number } | null>(null);
    // 확정 재렌더 후 스크롤로 이어받을 앵커: 옛 canvas 좌표(u,v)의 지점이 뷰포트 (offX,offY)에 있었다.
    const pdfPinchRestoreRef = useRef<{ u: number; v: number; offX: number; offY: number; factor: number } | null>(
        null
    );

    // 핀치 transform 의 대상. Document 가 아니라 그 안쪽 Page 인 이유: 오버스크롤 여백(padding)이
    // Document 에 있는데 transform 이 Document 에 걸리면 여백까지 배율에 딸려가 앵커 계산이 어긋난다.
    const getPdfDocEl = () => pdfViewerRef.current?.querySelector<HTMLElement>(".react-pdf__Page") ?? null;

    // 확정 재렌더를 기다리는 동안 옛 화면을 덮어둘 스냅샷 canvas.
    // react-pdf 는 배율이 바뀌면 같은 canvas 의 크기를 바꾸는데, canvas 는 크기가 바뀌는 순간 비트맵이
    // 지워져 pdf.js 가 다시 그릴 때까지 빈 화면이 비친다(→ 깜빡임). 확정 직전 비트맵을 복사해 그 자리에
    // 얹어 두고, 새 canvas 가 그려진 프레임에 걷어낸다.
    const pdfSnapshotRef = useRef<HTMLCanvasElement | null>(null);
    // 스냅샷을 붙일 곳 — 뷰어(스크롤 컨테이너)가 아니라 그 부모다. 뷰어 안에 붙이면 확정 시
    // 콘텐츠 크기 변화로 스크롤이 클램프될 때 스냅샷째로 화면이 밀린다(축소 확정에서 흔들림의 주범).
    // 부모에 뷰포트 좌표로 고정하면 재렌더 대기 동안 화면이 완전히 동결된다.
    const pdfOuterRef = useRef<HTMLDivElement | null>(null);

    /** 현재 PDF canvas 의 화면 그대로를 뷰포트 고정 스냅샷으로 덮는다. 성공 여부를 돌려준다. */
    const createPdfSnapshotOverlay = (): boolean => {
        const outer = pdfOuterRef.current;
        const canvas = getPdfDocEl()?.querySelector("canvas");
        if (!outer || !canvas || !canvas.width || !canvas.height) return false;
        const snap = document.createElement("canvas");
        snap.width = canvas.width;
        snap.height = canvas.height;
        const ctx = snap.getContext("2d");
        if (!ctx) return false;
        ctx.drawImage(canvas, 0, 0);
        // getBoundingClientRect 는 핀치 transform 이 반영된 "보이는" 위치/크기 — 그 자리에 그대로 얹는다.
        // (부모는 스크롤하지 않으므로 이 좌표는 대기 동안 변하지 않는다)
        const rect = canvas.getBoundingClientRect();
        const outerRect = outer.getBoundingClientRect();
        Object.assign(snap.style, {
            position: "absolute",
            left: `${rect.left - outerRect.left}px`,
            top: `${rect.top - outerRect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            pointerEvents: "none",
            zIndex: "1",
        });
        outer.appendChild(snap);
        pdfSnapshotRef.current = snap;
        return true;
    };

    /**
     * 그려 둔 페이지(0.2.35 — 1 → 2 → 1 로 돌아가면 1 이 다시 그려지기 전에 백지부터 보였다).
     * 페이지를 다 그릴 때마다 그 그림을 복사해 둔다(배율 · 회전이 다르면 다른 그림이다 — 열쇠에 넣는다).
     * 그린 적 있는 페이지로 옮기면 복사본을 그 자리에 먼저 얹고, 새로 다 그려지면 걷는다. 그림은 메모리를 많이 먹어 최근 몇 장만 둔다.
     */
    // 6 → 12(0.2.45) — 앞뒤 쪽을 미리 그려 두므로(prerenderPdfNeighbors) 지나온 쪽과 함께 넉넉히 둔다. 메모리를 더 써서 넘길 때 흰 화면을 없앤다.
    const PDF_PAGE_CACHE_MAX = 12;
    // 그림과 함께 화면에 보이던 크기(CSS px)를 둔다 — 페이지를 옮기는 순간 react-pdf 의 canvas 는 기본 크기(300×150)로
    // 바뀌어 있을 때가 있어, 그 canvas 를 재면 작은 그림이 보였다가 커졌다(0.2.36 사용자 지적).
    const pdfPageCacheRef = useRef(new Map<string, { canvas: HTMLCanvasElement; width: number; height: number }>());
    /** 마지막으로 그려진 페이지의 화면 자리(바깥 상자 기준) — 지금 canvas 를 믿을 수 없을 때 쓴다. */
    const pdfLastPageRectRef = useRef<{ left: number; top: number } | null>(null);
    const pdfNavOverlayRef = useRef(false);
    const pdfPageKeyOf = (page: number) => `${page}:${rotation}:${pdfRenderWidth}`;

    /** 방금 그린 페이지를 복사해 둔다. */
    const rememberPdfPage = () => {
        const canvas = getPdfDocEl()?.querySelector("canvas");
        if (!canvas || !canvas.width || !canvas.height) return;
        const copy = document.createElement("canvas");
        copy.width = canvas.width;
        copy.height = canvas.height;
        const ctx = copy.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(canvas, 0, 0);
        const rect = canvas.getBoundingClientRect();
        const outerRect = pdfOuterRef.current?.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        if (outerRect) pdfLastPageRectRef.current = { left: rect.left - outerRect.left, top: rect.top - outerRect.top };
        const cache = pdfPageCacheRef.current;
        const key = pdfPageKeyOf(pageNumber);
        cache.delete(key);
        cache.set(key, { canvas: copy, width: rect.width, height: rect.height });
        while (cache.size > PDF_PAGE_CACHE_MAX) {
            const oldest = cache.keys().next().value;
            if (oldest === undefined) break;
            cache.delete(oldest);
        }
    };

    /**
     * 그려 둔 페이지를 그렸을 때의 크기 그대로 얹는다. 자리는 지금 페이지 canvas 가 제대로 된 크기면 그 자리,
     * 아니면(기본 크기로 바뀐 순간) 마지막으로 그려진 페이지 자리. 성공 여부를 돌려준다.
     */
    const showCachedPdfPage = (cached: { canvas: HTMLCanvasElement; width: number; height: number }): boolean => {
        const outer = pdfOuterRef.current;
        if (!outer) return false;
        const outerRect = outer.getBoundingClientRect();
        const now = getPdfDocEl()?.querySelector("canvas")?.getBoundingClientRect();
        const trusted = now && Math.abs(now.width - cached.width) < cached.width * 0.1;
        const at = trusted ? { left: now.left - outerRect.left, top: now.top - outerRect.top } : pdfLastPageRectRef.current;
        if (!at) return false;
        const snap = document.createElement("canvas");
        snap.width = cached.canvas.width;
        snap.height = cached.canvas.height;
        const ctx = snap.getContext("2d");
        if (!ctx) return false;
        ctx.drawImage(cached.canvas, 0, 0);
        Object.assign(snap.style, {
            position: "absolute",
            left: `${at.left}px`,
            top: `${at.top}px`,
            width: `${cached.width}px`,
            height: `${cached.height}px`,
            pointerEvents: "none",
            zIndex: "1",
        });
        outer.appendChild(snap);
        pdfSnapshotRef.current = snap;
        return true;
    };

    /**
     * 앞뒤 쪽을 미리 그려 둔다(0.2.45 — 사용자 지적 "쪽을 넘길 때 흰 화면이 잠깐 나오고 그려진다, 메모리를 써서라도 빠르게").
     * 처음 가는 쪽은 받고(부분 받기) 그릴 때까지 비어 있었다. 지금 쪽이 그려지면 다음 · 이전 · 다다음 쪽을 같은 폭 · 배율 · 회전으로
     * 화면 밖 canvas 에 그려 그린 쪽 저장소(pdfPageCacheRef)에 넣는다 — 넘기면 그 그림이 먼저 얹힌다(showCachedPdfPage).
     * 다른 쪽으로 옮기거나 배율을 바꾸면 하던 것은 버린다(gen).
     */
    const prerenderGenRef = useRef(0);
    const prerenderPdfNeighbors = (attempt = 0) => {
        const doc = pdfDocRef.current;
        if (!doc) return;
        const gen = ++prerenderGenRef.current;
        const width = pdfRenderWidth;
        const display = pdfDisplayWidth;
        const userRotation = rotation;
        const current = pageNumber;
        const keyOf = (n: number) => `${n}:${userRotation}:${width}`;
        const targets = [current + 1, current - 1, current + 2].filter((n) => n >= 1 && n <= doc.numPages && !pdfPageCacheRef.current.has(keyOf(n)));
        void (async () => {
            for (const n of targets) {
                if (gen !== prerenderGenRef.current) return;
                try {
                    const page = await doc.getPage(n);
                    const rot = (((page.rotate + userRotation) % 360) + 360) % 360;
                    const base = page.getViewport({ scale: 1, rotation: rot });
                    const ratio = window.devicePixelRatio || 1;
                    const viewport = page.getViewport({ scale: (width / base.width) * ratio, rotation: rot });
                    const canvas = document.createElement("canvas");
                    canvas.width = Math.floor(viewport.width);
                    canvas.height = Math.floor(viewport.height);
                    const context = canvas.getContext("2d");
                    if (!context) return;
                    await page.render({ canvasContext: context, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
                    if (gen !== prerenderGenRef.current) return;
                    const cache = pdfPageCacheRef.current;
                    cache.delete(keyOf(n));
                    cache.set(keyOf(n), { canvas, width: display, height: (display * base.height) / base.width });
                    while (cache.size > PDF_PAGE_CACHE_MAX) {
                        const oldest = cache.keys().next().value;
                        if (oldest === undefined) break;
                        cache.delete(oldest);
                    }
                } catch {
                    // 문서를 막 연 때는 썸네일이 같은 쪽을 그리며 그리기가 취소되기도 한다 — 잠깐 뒤 다시(3번까지). 문서가 닫혔으면 gen 이 달라 멈춘다.
                    if (gen === prerenderGenRef.current && attempt < 3) window.setTimeout(() => gen === prerenderGenRef.current && prerenderPdfNeighbors(attempt + 1), 800);
                    return;
                }
            }
        })();
    };

    /** 스냅샷 오버레이를 제거하고 숨겨둔 Document 를 되살린다. */
    const removePdfSnapshotOverlay = () => {
        pdfSnapshotRef.current?.remove();
        pdfSnapshotRef.current = null;
        const el = getPdfDocEl();
        if (el) el.style.visibility = "";
    };

    /** 현재 핀치 상태를 Document 의 transform 으로 반영한다(다음 프레임에 1회 — pointermove 스로틀). */
    const schedulePdfPinchApply = () => {
        if (pdfPinchFrameRef.current) return;
        pdfPinchFrameRef.current = requestAnimationFrame(() => {
            pdfPinchFrameRef.current = 0;
            const p = pdfPinchRef.current;
            const el = getPdfDocEl();
            if (!p || !el) return;
            el.style.transition = "none";
            el.style.transformOrigin = "top left"; // tx,ty 계산이 좌상단 기준이므로 origin 도 좌상단
            el.style.transform = `translate(${p.tx}px, ${p.ty}px) scale(${p.k})`;
            // 이 프레임에 화면에 칠해지는 상태를 기록 — 확정은 이 값 기준(위 pdfPinchAppliedRef 주석 참고).
            pdfPinchAppliedRef.current = { k: p.k, tx: p.tx, ty: p.ty, midX: p.lastMidX, midY: p.lastMidY };
        });
    };

    /** PDF 핀치 잔여물(transform·예약 프레임·앵커)을 정리한다. */
    const resetPdfPinch = () => {
        if (pdfPinchFrameRef.current) {
            cancelAnimationFrame(pdfPinchFrameRef.current);
            pdfPinchFrameRef.current = 0;
        }
        pdfPinchRef.current = null;
        pdfPinchRestoreRef.current = null;
        pdfPinchAppliedRef.current = null;
        removePdfSnapshotOverlay();
        const el = getPdfDocEl();
        if (el) {
            el.style.transform = "";
            el.style.willChange = "auto";
        }
    };

    /** 핀치 추적을 시작한다(현재 화면 기하를 실측해 기준으로 잡는다). */
    const startPdfPinch = (pts: readonly { x: number; y: number }[]) => {
        const el = getPdfDocEl();
        const viewer = pdfViewerRef.current;
        if (!el || !viewer) return;
        if (el.style.transform) el.style.transform = ""; // 고아 transform 방어(정상 흐름엔 없다)
        const rect = el.getBoundingClientRect(); // transform 없는 상태의 화면 위치
        const viewerRect = viewer.getBoundingClientRect();
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        pdfPinchRef.current = {
            startDist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
            rectLeft: rect.left,
            rectTop: rect.top,
            pageW: rect.width,
            pageH: rect.height,
            viewerL: viewerRect.left,
            viewerT: viewerRect.top,
            viewerR: viewerRect.right,
            viewerB: viewerRect.bottom,
            startMidX: midX,
            startMidY: midY,
            lastMidX: midX,
            lastMidY: midY,
            k: 1,
            tx: 0,
            ty: 0,
        };
        // 시작 시점의 화면 상태 = 무변환. (첫 rAF 반영 전에 손을 떼면 이 값으로 확정 → 변화 없음)
        pdfPinchAppliedRef.current = { k: 1, tx: 0, ty: 0, midX, midY };
        el.style.willChange = "transform"; // 제스처 동안 합성 레이어로 승격
    };

    const handlePdfPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType !== "touch") return;
        pinchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const pts = [...pinchPointersRef.current.values()];
        if (pts.length === 2) {
            // 직전 확정의 재렌더를 기다리는 중이면(연달아 핀치) 시작을 미룬다 — 지금 스냅샷을 걷으면
            // react-pdf 가 숨겨둔(canvas visibility hidden)/미완성 canvas 가 드러나 흰 페이지가 번쩍인다.
            // 화면은 스냅샷으로 동결을 유지하고, 복원 프레임(finishPdfPinchCommit)에 포인터가 남아
            // 있으면 그때 새 기하를 실측해 핀치를 시작한다.
            if (pdfPinchRestoreRef.current || pdfSnapshotRef.current) return;
            startPdfPinch(pts);
        }
    };

    const handlePdfPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!pinchPointersRef.current.has(e.pointerId)) return;
        pinchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const p = pdfPinchRef.current;
        const pts = [...pinchPointersRef.current.values()];
        if (p && pts.length >= 2) {
            e.preventDefault();
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            // 전체 배율(scale×k)이 PDF 배율 한계를 넘지 않게 k 를 제한한다.
            const k = Math.min(
                Math.max(dist / p.startDist, PDF_MIN_SCALE / (scale || 1)),
                PDF_MAX_SCALE / (scale || 1)
            );
            const midX = (pts[0].x + pts[1].x) / 2;
            const midY = (pts[0].y + pts[1].y) / 2;
            // 초점 고정: 시작 중점이 가리키던 콘텐츠 지점이 현재 중점 아래에 오도록 이동을 보정한다.
            // (SvgZoomViewer 와 같은 식, origin 이 좌상단이라 중심 보정항만 rect 좌상단으로 대체)
            let tx = midX - p.rectLeft - k * (p.startMidX - p.rectLeft);
            let ty = midY - p.rectTop - k * (p.startMidY - p.rectTop);
            // 이동 제한: 페이지가 최소 PDF_OVERSCROLL_MIN_VISIBLE 만큼은 화면에 남게 한다.
            // 오버스크롤 여백으로 스크롤이 표현할 수 있는 범위와 정확히 일치시켜, 확정 시 위치가
            // 잘리지 않는다(= 손을 떼도 튀지 않는다).
            const minVis = PDF_OVERSCROLL_MIN_VISIBLE;
            tx = Math.min(p.viewerR - minVis - p.rectLeft, Math.max(p.viewerL + minVis - p.rectLeft - k * p.pageW, tx));
            ty = Math.min(p.viewerB - minVis - p.rectTop, Math.max(p.viewerT + minVis - p.rectTop - k * p.pageH, ty));
            p.k = k;
            p.tx = tx;
            p.ty = ty;
            p.lastMidX = midX;
            p.lastMidY = midY;
            schedulePdfPinchApply();
        }
    };

    const handlePdfPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        pinchPointersRef.current.delete(e.pointerId);
        if (pinchPointersRef.current.size >= 2) return;
        const p = pdfPinchRef.current;
        pdfPinchRef.current = null;
        if (!p) return;
        // 아직 화면에 안 칠해진 마지막 move 는 버린다(칠해진 적 없으니 버려도 사용자는 모른다).
        // 확정은 화면에 실제 보이는(applied) 상태 기준 — 미반영 값으로 확정하면 그 차이만큼 톡 튄다.
        if (pdfPinchFrameRef.current) {
            cancelAnimationFrame(pdfPinchFrameRef.current);
            pdfPinchFrameRef.current = 0;
        }
        const a = pdfPinchAppliedRef.current ?? { k: 1, tx: 0, ty: 0, midX: p.startMidX, midY: p.startMidY };
        pdfPinchAppliedRef.current = null;
        const committed = clampPdfScale(scale * a.k);
        // 배율이 사실상 그대로면 재렌더가 없어 onRenderSuccess 도 오지 않는다 — 여기서 바로 정리한다.
        // 두 손가락 팬만 한 경우(tx,ty≠0)는 transform 이동을 같은 프레임에 스크롤로 이어받아
        // 제자리를 유지한다(그냥 지우면 팬한 만큼 스냅백해 보인다).
        if (Math.abs(committed - scale) < 0.001) {
            const viewer = pdfViewerRef.current;
            resetPdfPinch();
            if (viewer) {
                viewer.scrollLeft -= a.tx;
                viewer.scrollTop -= a.ty;
            }
            return;
        }
        const viewer = pdfViewerRef.current;
        if (viewer) {
            // 화면에 칠해진 중점이 가리키던 옛 canvas 좌표(u,v)와 뷰포트상 위치를 앵커로 남긴다.
            const viewerRect = viewer.getBoundingClientRect();
            pdfPinchRestoreRef.current = {
                u: (a.midX - p.rectLeft - a.tx) / a.k,
                v: (a.midY - p.rectTop - a.ty) / a.k,
                offX: a.midX - viewerRect.left,
                offY: a.midY - viewerRect.top,
                factor: committed / (scale || 1), // 새 canvas 좌표 = 옛 좌표 × factor
            };
        }
        // 재렌더 대기 동안의 깜빡임 방지: 옛 canvas 비트맵을 스냅샷으로 그 자리에 덮어두고
        // Document 는 숨긴다(새 크기의 빈 canvas 가 스냅샷 밖으로 비치지 않게). 새 canvas 가
        // 그려지면(onRenderSuccess) 스냅샷을 걷고 스크롤을 이어받는다.
        if (createPdfSnapshotOverlay()) {
            const el = getPdfDocEl();
            if (el) {
                el.style.transform = "";
                el.style.visibility = "hidden";
            }
        }
        // (스냅샷 실패 시 폴백: transform 을 유지한 채 기다린다 — onRenderSuccess 에서 함께 걷는다)
        setScale(committed);
        // 캡 구간 등으로 렌더 폭이 그대로면 canvas 재렌더가 없어 onRenderSuccess 가 오지 않는다 —
        // React 가 새 CSS 표시 폭을 반영한 다음 프레임에 직접 복원한다(이미 복원됐으면 no-op).
        if (Math.round(Math.min(fitWidth * committed, maxRenderWidth)) === pdfRenderWidth) {
            requestAnimationFrame(() => finishPdfPinchCommit());
        }
    };

    // 오버스크롤 여백 때문에 콘텐츠가 항상 뷰포트보다 커서 m:auto 로는 가운데가 안 잡힌다 —
    // 첫 렌더·페이지 이동·화면맞추기 때 스크롤로 직접 센터를 잡는다(여백이 대칭이라 중앙 스크롤=문서 중앙).
    const pdfCenterPendingRef = useRef(true);
    const pdfLastPageKeyRef = useRef<string | null>(null); // 마지막으로 렌더된 "페이지:회전" — 바뀌면 재센터

    const centerPdfScroll = () => {
        const viewer = pdfViewerRef.current;
        if (!viewer) return;
        viewer.scrollLeft = (viewer.scrollWidth - viewer.clientWidth) / 2;
        viewer.scrollTop = (viewer.scrollHeight - viewer.clientHeight) / 2;
    };

    /**
     * 핀치 확정이 화면에 반영된 뒤(canvas 재렌더 완료, 또는 캡 구간의 CSS 폭 변경 반영 후) 스냅샷을
     * 걷어내고 앵커 지점이 같은 화면 위치에 오도록 스크롤을 이어받는다. 같은 동기 프레임에 처리해
     * 이음새가 없다. (스냅샷이 스크롤 오버플로를 붙잡고 있으므로 먼저 제거해야 스크롤 값이 정확하다)
     */
    const finishPdfPinchCommit = () => {
        const restore = pdfPinchRestoreRef.current;
        if (!restore) return;
        pdfPinchRestoreRef.current = null;
        const viewer = pdfViewerRef.current;
        const el = getPdfDocEl();
        if (!viewer || !el) return;
        removePdfSnapshotOverlay();
        el.style.transform = "";
        el.style.willChange = "auto";
        // 새 레이아웃 기준으로 앵커 지점의 현재 화면 위치를 실측해 오차만큼 스크롤한다.
        const docRect = el.getBoundingClientRect();
        const viewerRect = viewer.getBoundingClientRect();
        viewer.scrollLeft += docRect.left - viewerRect.left + restore.u * restore.factor - restore.offX;
        viewer.scrollTop += docRect.top - viewerRect.top + restore.v * restore.factor - restore.offY;
        // 재렌더 대기 중에 두 손가락이 이미 내려와 있었으면(핀치 시작을 미뤄둔 상태) 지금 시작한다.
        const pts = [...pinchPointersRef.current.values()];
        if (pts.length >= 2) startPdfPinch(pts);
    };

    /**
     * 재렌더된 PDF canvas 가 화면에 올라온 시점.
     * 핀치 확정 렌더면 스냅샷 정리+스크롤 이어받기, 새 문서/페이지 이동/회전이면 가운데 센터링.
     * 그 외(리사이즈 등)는 스크롤을 건드리지 않는다.
     */
    const handlePageRenderSuccess = () => {
        setPdfFirstPainted(true);
        const pageKey = `${pageNumber}:${rotation}`;
        rememberPdfPage();
        // 그려 둔 페이지를 얹어 두었으면 새로 다 그려졌으니 걷는다.
        if (pdfNavOverlayRef.current && !pdfPinchRestoreRef.current) {
            pdfNavOverlayRef.current = false;
            removePdfSnapshotOverlay();
        }
        if (pdfPinchRestoreRef.current) {
            pdfLastPageKeyRef.current = pageKey;
            finishPdfPinchCommit();
            return;
        }
        if (pdfCenterPendingRef.current || pdfLastPageKeyRef.current !== pageKey) {
            pdfCenterPendingRef.current = false;
            pdfLastPageKeyRef.current = pageKey;
            centerPdfScroll();
        }
    };

    // 페이지를 옮기면 — 그려 둔 그림이 있으면 새 페이지가 그려지기 전(화면에 칠하기 전)에 얹는다.
    const prevPdfPageRef = useRef(pageNumber);
    useLayoutEffect(() => {
        if (prevPdfPageRef.current === pageNumber) return;
        const previousPage = prevPdfPageRef.current;
        prevPdfPageRef.current = pageNumber;
        if (pdfPinchRestoreRef.current) return;
        // 새 쪽 그림이 아직 없으면(미리 그리기 전) 방금까지 보던 쪽을 그대로 덮어 둔다 — 새 쪽이 다 그려지면 걷힌다(0.2.45).
        // 흰 화면 대신 앞 쪽이 잠깐 남았다가 바뀐다.
        const cached = pdfPageCacheRef.current.get(pdfPageKeyOf(pageNumber)) ?? pdfPageCacheRef.current.get(pdfPageKeyOf(previousPage));
        if (pdfNavOverlayRef.current) {
            pdfNavOverlayRef.current = false;
            removePdfSnapshotOverlay();
        }
        if (cached && showCachedPdfPage(cached)) pdfNavOverlayRef.current = true;
        // 쪽을 넘기면 바로 가운데로(0.2.35) — 옆으로 밀어 넘길 때 그 손가락이 문서를 가로로 굴린 채로 남아, 다음 쪽이 반쯤 잘려 보였다
        // (2026-10-30 사용자 지적). 그려 둔 쪽이면 새로 그려지지 않아 onRenderSuccess 의 센터링이 오지 않을 수 있다 — 여기서도 잡고,
        // 밀기 관성이 남아 있을 수 있어 다음 두 프레임에 한 번씩 더 잡는다. 새로 그려지는 쪽은 onRenderSuccess 가 한 번 더 맞춘다.
        pdfCenterPendingRef.current = true;
        centerPdfScroll();
        requestAnimationFrame(() => {
            centerPdfScroll();
            requestAnimationFrame(centerPdfScroll);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pageNumber]);

    // 언마운트 시 예약된 핀치 프레임을 정리한다.
    useEffect(
        () => () => {
            if (pdfPinchFrameRef.current) {
                cancelAnimationFrame(pdfPinchFrameRef.current);
            }
        },
        []
    );

    // 회전
    const handleRotateLeft = () => {
        setRotation((prev) => prev - 90);
    };

    const handleRotateRight = () => {
        setRotation((prev) => prev + 90);
    };

    // 화면에 맞추기
    const handleFitScreen = () => {
        const fileType = resolveFileType(file?.name || "", detectedMime);

        // 핀치 미리보기 transform 이 남아 있으면 배율 1.0 위에 겹쳐 어긋난다. 함께 정리한다.
        resetPdfPinch();

        if (fileType === "text" || fileType === "html" || fileType === "code" || fileType === "spreadsheet") {
            // 텍스트, HTML, 코드, 스프레드시트 파일은 기본 폰트 크기로 초기화
            setTextFontSize(14);
        } else if (fileType === "pdf") {
            // PDF 는 배율 1.0 자체가 뷰어 영역에 꽉 맞는 크기이므로 배율만 되돌린다.
            setScale(1);
            if (scale === 1 && rotation === 0) {
                centerPdfScroll(); // 재렌더가 없을 것이므로 즉시 가운데로
            } else {
                pdfCenterPendingRef.current = true; // 재렌더 완료 시 가운데로
            }
        } else {
            // 이미지는 배율뿐 아니라 팬 이동값도 되돌려야 원래 자리로 온다(state 변화가 없어도 즉시 반영).
            resetImageGesture();
            imageViewRef.current = { scale: 1, tx: 0, ty: 0, rotation: 0 };
            applyImageView(true);
            setScale(1);
        }
        setRotation(0);
    };

    // 드래그 스크롤 이벤트 핸들러
    const handleMouseDown = (e: React.MouseEvent, element: HTMLElement) => {
        setIsDragging(true);
        setDragStart({ x: e.clientX, y: e.clientY });
        setScrollStart({ x: element.scrollLeft, y: element.scrollTop });
        e.preventDefault();
    };

    const handleMouseMove = useCallback(
        (e: MouseEvent, element: HTMLElement) => {
            if (!isDragging) return;

            const deltaX = e.clientX - dragStart.x;
            const deltaY = e.clientY - dragStart.y;

            element.scrollLeft = scrollStart.x - deltaX;
            element.scrollTop = scrollStart.y - deltaY;

            e.preventDefault();
        },
        [isDragging, dragStart, scrollStart]
    );

    const handleMouseUp = useCallback(() => {
        setIsDragging(false);
        document.body.style.cursor = "default";
    }, []);

    // 전역 마우스 이벤트 리스너 등록
    useEffect(() => {
        if (isDragging) {
            const handleGlobalMouseMove = (e: MouseEvent) => {
                const scrollableElements = document.querySelectorAll(".draggable-scroll");
                scrollableElements.forEach((element) => {
                    handleMouseMove(e, element as HTMLElement);
                });
            };

            document.addEventListener("mousemove", handleGlobalMouseMove);
            document.addEventListener("mouseup", handleMouseUp);

            // 드래그 중 텍스트 선택 방지
            document.body.style.userSelect = "none";

            return () => {
                document.removeEventListener("mousemove", handleGlobalMouseMove);
                document.removeEventListener("mouseup", handleMouseUp);
                document.body.style.userSelect = "";
                document.body.style.webkitUserSelect = "";
            };
        }
    }, [isDragging, handleMouseMove, handleMouseUp]);

    // 로딩 완료 핸들러
    const handleLoadingComplete = useCallback(() => {
        setLoading(false);
        setShowLoading(false);
    }, []);

    // 워크시트 데이터 로드 함수
    const loadWorksheetData = useCallback(async (workbook: any, sheetName: string) => {
        setWorksheetLoading(true);
        setLoadingVisible(true);

        try {
            // 약간의 지연을 추가하여 로딩 효과를 보이게 함
            await new Promise((resolve) => setTimeout(resolve, 500));

            const worksheet = workbook.Sheets[sheetName];

            // range를 사용하여 실제 데이터 범위 확인
            const range = XLSX.utils.decode_range(worksheet["!ref"] || "A1");
            console.debug("Excel range:", range);

            // header: 1 옵션으로 배열의 배열 형태로 변환
            const jsonData = XLSX.utils.sheet_to_json(worksheet, {
                header: 1,
                range: range,
                defval: "", // 빈 셀은 빈 문자열로 처리
            });

            // console.debug("Excel raw data:", jsonData);

            // react-spreadsheet 형식으로 변환
            const formattedData = jsonData.map((row: any) =>
                row.map((cell: any) => ({
                    value: cell != null ? String(cell) : "",
                }))
            );

            // console.debug("Excel formatted data:", formattedData);
            setSpreadsheetData(formattedData);

            // 데이터 로드 완료 후 페이드아웃 시작을 위해 약간의 지연
            await new Promise((resolve) => setTimeout(resolve, 200));
        } catch (error) {
            console.error("워크시트 로드 오류:", error);
        } finally {
            // 페이드아웃 시작
            setLoadingVisible(false);
        }
    }, []);

    // 워크시트 로딩 완료 핸들러 (페이드아웃 완료 후 호출)
    const handleWorksheetLoadingComplete = useCallback(() => {
        setWorksheetLoading(false);
    }, []);

    // 워크시트 변경 핸들러
    const handleWorksheetChange = useCallback(
        (sheetName: string) => {
            if (styledBook) {
                setSelectedWorksheet(sheetName);
                return;
            }
            if (workbookData) {
                setSelectedWorksheet(sheetName);
                loadWorksheetData(workbookData, sheetName);
            }
        },
        [workbookData, loadWorksheetData, styledBook]
    );

    // 모달 닫기
    const handleClose = () => {
        // 제스처 도중 닫으면 포인터 캡처가 남아 이후 터치가 죽은 요소로 라우팅된다 — 먼저 정리한다.
        resetImageGesture();
        setCopyNotice("");
        // 보기 상태(파일 · 확대 · 회전 · PDF 쪽 …)는 여기서 비우지 않는다 — 닫힘 효과가 끝난 뒤 resetViewState(onExited)가 비운다.
        // 여기서 비우면 효과 중에 인쇄 단추(fileUrl 이 있어야 선다)가 먼저 사라지고 확대 · 회전이 되돌아가 보였다(0.2.34).
        onClose();
    };

    // PDF 렌더 회전값(자체 회전 + 사용자 회전)을 0/90/180/270 으로 정규화한다.
    const effectivePdfRotation = (((pageBaseRotation + rotation) % 360) + 360) % 360;

    // 90/270도 회전 시에는 화면상 가로/세로가 뒤집힌다.
    const displayAspect = rotation % 180 === 0 ? pageAspect : pageAspect > 0 ? 1 / pageAspect : 0;

    // 뷰어 영역에 꽉 차는 기준 폭(=배율 100%)을 구한다. 실측 전에는 임시 기본값을 쓴다.
    const availableWidth = Math.max(viewerSize.width - PDF_VIEWER_GUTTER, PDF_MIN_RENDER_WIDTH);
    const availableHeight = Math.max(viewerSize.height - PDF_VIEWER_GUTTER, PDF_MIN_RENDER_WIDTH);
    const fitWidth =
        viewerSize.width > 0 && displayAspect > 0
            ? Math.min(availableWidth, availableHeight * displayAspect)
            : pdfOrientation === "portrait"
              ? 600
              : 800;

    // 실제 렌더 폭 = 화면에 맞춘 폭 × 사용자 배율 (이 값으로 다시 래스터화되어 확대해도 선명하다).
    // 단 캔버스는 devicePixelRatio 가 곱해지므로, 큰 화면 + 최대 배율에서 브라우저 캔버스
    // 한계를 넘어 렌더가 통째로 실패하지 않도록 상한을 건다.
    const devicePixelRatio = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const maxRenderWidth =
        (PDF_MAX_CANVAS_PX / devicePixelRatio) * (displayAspect > 0 ? Math.min(1, displayAspect) : 1);
    const pdfRenderWidth = Math.round(Math.min(fitWidth * scale, maxRenderWidth));
    // 화면 표시 폭 — 렌더 해상도가 canvas 한계로 캡돼도 표시 크기는 배율대로 커진다
    // (캡을 넘는 구간은 canvas 를 CSS 로 늘려 보여준다 → 고배율에서 약간 소프트).
    const pdfDisplayWidth = Math.round(fitWidth * scale);
    const pdfDisplayOverscaled = pdfDisplayWidth > pdfRenderWidth;

    // 넘길 쪽을 뒤에서 미리 받아 그려 둔다(0.2.45) — 쪽 · 폭 · 회전 · 문서가 바뀌고 잠깐(0.4초) 뒤.
    // 첫 쪽이 그려진 순간에 바로 그리면 썸네일 목록이 서며 폭이 바뀌어, 다른 폭으로 그린 것이 쓰이지 못했다.
    useEffect(() => {
        if (!file || !pdfDoc) return;
        const timer = window.setTimeout(prerenderPdfNeighbors, 400);
        return () => window.clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pdfDoc, pageNumber, pdfRenderWidth, rotation]);

    // 조기 return 은 모든 훅 아래에 둔다(0.2.50) — 닫힌 채(file 없음) 마운트된 뒤 파일을 넣어 열면
    // 위 useEffect 가 그때 처음 불려 훅 수가 달라지고 React #310 으로 앱 전체가 죽었다.
    if (!file) return null;

    const fileType = resolveFileType(file.name, detectedMime);

    // 모바일 PDF 오버스크롤 여백: 문서 둘레에 (뷰포트 − 최소가시폭)만큼 스크롤 여백을 둬서
    // 핀치/스크롤로 문서를 구석까지 밀어둘 수 있게 한다(최소 PDF_OVERSCROLL_MIN_VISIBLE 은 남음).
    // 데스크탑은 휠=페이지넘김·fit 배율 무스크롤 UX 를 유지해야 하므로 적용하지 않는다.
    const pdfOverscrollX = Math.max(16, Math.round(viewerSize.width) - PDF_OVERSCROLL_MIN_VISIBLE);
    const pdfOverscrollY = Math.max(16, Math.round(viewerSize.height) - PDF_OVERSCROLL_MIN_VISIBLE);

    // PDF 방향성에 따른 동적 크기 계산
    const sidebarWidth = pdfOrientation === "landscape" ? "200px" : "150px";
    const thumbnailScale = pdfOrientation === "landscape" ? 0.18 : 0.17;

    /** PDF 페이지 썸네일 사이드바(데스크탑은 인라인, 모바일은 드로어에서 재사용). */
    const renderPdfThumbnails = () =>
        numPages ? (
            <Box
                ref={sidebarRef}
                sx={{
                    width: sidebarWidth,
                    height: "100%",
                    backgroundColor: "grey.900",
                    borderRight: "1px solid",
                    borderColor: "grey.800",
                    overflow: "auto",
                    p: 2,
                }}
            >
                {Array.from({ length: numPages }, (_, index) => (
                    <Box
                        key={index + 1}
                        ref={(el: HTMLDivElement | null) => {
                            thumbnailRefs.current[index] = el;
                        }}
                    >
                        <Box
                            sx={{
                                mb: 0,
                                p: 1,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                cursor: "pointer",
                                border: pageNumber === index + 1 ? "2px solid" : "1px solid",
                                borderColor: pageNumber === index + 1 ? "primary.main" : "grey.400",
                                borderRadius: 1,
                                overflow: "hidden",
                                backgroundColor: "white",
                                "&:hover": {
                                    borderColor: "primary.main",
                                },
                                aspectRatio: pdfOrientation === "landscape" ? "4 / 3" : "3 / 4",
                            }}
                            onClick={() => {
                                setPageNumber(index + 1);
                                // 모바일: 썸네일로 페이지 이동 시 드로어를 닫는다.
                                if (isMobile) setThumbnailDrawerOpen(false);
                            }}
                        >
                            {/* 본문이 연 문서를 그대로 쓴다(따로 열지 않는다). 보이는 썸네일만, 본문 첫 쪽이 그려진 뒤에 그린다(0.2.43). */}
                            <LazyThumbnail ready={Boolean(pdfDoc) && pdfFirstPainted}>
                                {pdfDoc ? (
                                    <Page
                                        pdf={pdfDoc}
                                        pageNumber={index + 1}
                                        scale={thumbnailScale}
                                        loading={<div style={{ display: "none" }} />}
                                        // 썸네일은 텍스트/주석 레이어가 필요 없다 — 레이어 CSS 의존을 없애고 렌더도 가볍게.
                                        renderAnnotationLayer={false}
                                        renderTextLayer={false}
                                    />
                                ) : null}
                            </LazyThumbnail>
                        </Box>
                        <Typography
                            variant="caption"
                            sx={{
                                display: "block",
                                textAlign: "center",
                                p: 0.5,
                                mb: 1,
                                color: pageNumber === index + 1 ? "primary.light" : "grey.400",
                                fontWeight: pageNumber === index + 1 ? "bold" : "normal",
                            }}
                        >
                            {index + 1}
                        </Typography>
                    </Box>
                ))}
            </Box>
        ) : null;

    // 파일 내용 렌더링
    const renderFileContent = () => {
        // 엑셀 파일의 경우 워크시트 로딩만 사용하고 기본 로딩은 표시하지 않음
        const fileType = resolveFileType(file?.name || "", detectedMime);
        const isSpreadsheet = fileType === "spreadsheet";

        // 사진은 로딩 화면을 거치지 않는다(0.2.19). 화면 녹화로 확인한 현상: 사진을 받는 데 0.2초가 넘어 로딩 표시가 떴을 때만,
        // 그 표시가 흐려지며 사라지고 사진으로 바뀌는 순간 화면 왼쪽 위 한 조각이 몇 번 깜박였다(밑 화면이 비치거나 검게 비었다).
        // 흐려지는 움직임과 내용 갈아 끼우기가 겹치면 폰 브라우저가 그 조각을 다시 그리다 놓친다. 사진은 받는 동안 검은 화면으로 두었다가 그대로 띄운다.
        const isImage = fileType === "image";
        if (isImage && !fileUrl && !error) {
            // 미리 보일 사진(file.previewUrl)이 있으면 원본을 받는 동안 그것을 원본과 같은 자리 · 크기로 띄운다(0.2.31 — 큰 원본을
            // 받는 동안 검은 화면만 한동안 보였다). 원본이 준비되면 아래 사진 칸이 그 자리를 그대로 이어받는다(같은 여백 · contain).
            const preview = typeof file?.previewUrl === "string" ? file.previewUrl : "";
            if (preview) {
                return (
                    <Box
                        sx={{
                            display: "flex",
                            justifyContent: "center",
                            alignItems: "center",
                            height: "100%",
                            backgroundColor: "#000",
                            p: 2,
                        }}
                    >
                        <img
                            src={preview}
                            alt={file?.name ?? ""}
                            draggable={false}
                            style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", display: "block" }}
                        />
                    </Box>
                );
            }
            return <Box sx={{ height: "100%", minHeight: 400, backgroundColor: "#000" }} />;
        }

        if (showLoading && !isSpreadsheet && !isImage) {
            return (
                <Box
                    sx={{
                        display: "flex",
                        height: "100%",
                        width: "100%",
                        alignItems: "center",
                        justifyContent: "center",
                        // 검은 바탕에서 보는 종류(사진·PDF·영상·소리)는 받는 동안에도 검게 둔다(0.2.13) —
                        // 흰 로딩 화면이 잠깐 떴다가 검은 화면으로 바뀌면 사진을 열 때마다 번쩍인다.
                        ...(["image", "pdf", "video", "audio"].includes(fileType) ? { backgroundColor: "#000" } : {}),
                    }}
                >
                    {/* 로딩 표시는 화면 전체를 밝은 막으로 덮는다 — 검은 바탕에서 보는 종류에서는 막을 끄고 돌아가는 표시만 둔다(0.2.15).
                        막이 있으면 사진을 열 때마다 화면이 하얗게 번쩍였다가 검어진다. */}
                    <LoadingProgress
                        visible={loading}
                        exitDelay={100}
                        onComplete={handleLoadingComplete}
                        {...(["image", "pdf", "video", "audio"].includes(fileType) ? { background: { show: false } } : {})}
                    />
                </Box>
            );
        }

        if (error) {
            return (
                <Box display="flex" justifyContent="center" alignItems="center" minHeight={400} flexDirection="column">
                    <Typography color="error" variant="h6">
                        {error}
                    </Typography>
                    <Typography color="text.secondary" variant="body2" sx={{ mt: 1 }}>
                        {t.downloadToCheck}
                    </Typography>
                </Box>
            );
        }

        if (!fileUrl) return null;

        switch (fileType) {
            case "image":
                return (
                    <Box
                        ref={imageViewportRef}
                        // 확대/이동/핀치를 Pointer 로 직접 처리한다(SvgZoomViewer 와 동일 방식).
                        // 자체 핀치를 쓰므로 전역 핀치 차단(blockPinchGesture)에서 제외한다.
                        data-allow-pinch="true"
                        onPointerDown={handleImagePointerDown}
                        onPointerMove={handleImagePointerMove}
                        onPointerUp={handleImagePointerUp}
                        onPointerCancel={handleImagePointerUp}
                        sx={{
                            display: "flex",
                            justifyContent: "center",
                            alignItems: "center",
                            minHeight: 400,
                            // 변환(transform)은 레이아웃 크기를 바꾸지 않아 스크롤이 생기지 않는다 —
                            // 넘치는 부분은 잘라내고 이동은 팬 제스처가 담당한다.
                            overflow: "hidden",
                            height: "100%",
                            backgroundColor: "#000", // PDF와 동일한 배경색
                            p: 2, // 패딩 추가
                            // 브라우저 기본 제스처(스크롤·확대)를 끄고 팬/핀치를 우리가 처리한다.
                            touchAction: "none",
                            overscrollBehavior: "contain",
                            userSelect: "none",
                            "&:active": { cursor: "grabbing" },
                        }}
                    >
                        <img
                            ref={attachImageContent}
                            src={fileUrl}
                            alt={file.name}
                            draggable={false}
                            // 다 풀린 뒤에 한 번에 그린다 — 큰 사진이 풀리는 대로 조각조각 나타나지 않게(0.2.16).
                            decoding="sync"
                            style={{
                                maxWidth: "100%",
                                maxHeight: "100%",
                                objectFit: "contain",
                                display: "block",
                                // 변환값은 applyImageView 가 DOM style 로 직접 기록한다(리렌더 없이 손가락을 따라오게).
                                // 처음에는 걸지 않는다 — 걸려 있으면 제자리여도 따로 떼어 낸 층에 그려진다(applyImageView 주석).
                                transformOrigin: "center center",
                                pointerEvents: "none", // 드래그 중 이미지 선택 방지
                            }}
                        />
                    </Box>
                );

            case "pdf":
                return (
                    <>
                        <Box
                            ref={pdfOuterRef}
                            sx={{
                                width: "100%",
                                height: bodyHeight,
                                display: "flex",
                                backgroundColor: "#000", // 문서·영상은 검은 바탕에서 본다(내용이 흰 종이라 경계가 또렷하다)
                                // 핀치 확정 대기용 스냅샷(absolute·뷰포트 고정)의 기준 + 스냅샷이 영역 밖(헤더 등)을
                                // 덮지 않게 잘라낸다.
                                position: "relative",
                                overflow: "hidden",
                            }}
                        >
                            {/* 썸네일 사이드바 — 데스크탑은 인라인, 모바일은 헤더 메뉴 아이콘으로 여는 드로어(아래)로 표시. */}
                            {!isMobile && renderPdfThumbnails()}

                            {/* 메인 PDF 뷰어 */}
                            <Box
                                ref={attachPdfViewer}
                                className="draggable-scroll"
                                onMouseDown={(e) => {
                                    const element = e.currentTarget;
                                    handleMouseDown(e, element);
                                }}
                                // 모바일 두 손가락 핀치 줌 — SvgZoomViewer 방식(초점 고정 + DOM transform 직접 기록).
                                // canvas 재렌더가 무거우므로 핀치 중에는 미리보기 transform 만 주고 손을 뗄 때 확정한다.
                                data-allow-pinch="true"
                                onPointerDown={handlePdfPointerDown}
                                onPointerMove={handlePdfPointerMove}
                                onPointerUp={handlePdfPointerUp}
                                onPointerCancel={handlePdfPointerUp}
                                sx={{
                                    flex: 1,
                                    display: "flex",
                                    flexDirection: "column",
                                    overflow: "auto",
                                    height: "100%",
                                    // 데스크탑: 상하 숨통 패딩. 모바일: 오버스크롤 여백이 대신하고,
                                    // 뷰어 패딩이 있으면 핀치 이동 클램프(뷰어 경계 기준)와 어긋난다.
                                    py: isMobile ? 0 : 2,
                                    // 콘텐츠 크기가 바뀔 때 브라우저의 스크롤 자동보정(scroll anchoring)이
                                    // 핀치 확정의 수동 스크롤 보정과 겹쳐 이중 보정(흔들림)을 만든다 — 끈다.
                                    overflowAnchor: "none",
                                    // 두 손가락 제스처를 브라우저 기본 확대에 뺏기지 않고 우리가 처리한다(한 손가락 팬 스크롤은 유지).
                                    // 확대하지 않았으면(화면 맞춤) 가로 팬을 막는다(0.2.37) — 오버스크롤 여백 때문에 넓이가 화면보다 커서,
                                    // 옆으로 밀어 쪽을 넘기는 손가락이 문서를 먼저 왼쪽으로 굴렸다(2026-10-30 사용자 지적). 가로 스크롤은 확대했을 때만.
                                    touchAction: scale > 1.01 ? "pan-x pan-y" : "pan-y",
                                    ...(isMobile && scale <= 1.01 ? { overflowX: "hidden" } : {}),
                                    // 확대로 컨텐츠가 넘칠 때 flex center 는 시작 부분을 잘라먹으므로
                                    // margin auto 로 가운데 정렬한다(넘치면 스크롤 가능).
                                    // 핀치 미리보기 transform 은 sx 가 아니라 핀치 핸들러가 안쪽 Page 의 DOM style 에
                                    // 직접 기록한다(매 move 리렌더 없이 손가락을 따라가게 — schedulePdfPinchApply 참고).
                                    // 모바일은 Document 에 오버스크롤 여백을 줘서 문서를 구석까지 밀 수 있게 한다.
                                    "& > .react-pdf__Document": {
                                        m: "auto",
                                        ...(isMobile && {
                                            px: `${pdfOverscrollX}px`,
                                            py: `${pdfOverscrollY}px`,
                                        }),
                                        // 렌더 해상도 캡을 넘는 배율: canvas 를 CSS 로 표시 폭까지 늘린다.
                                        // (react-pdf 가 canvas 에 inline width/height 를 박으므로 !important 필요)
                                        ...(pdfDisplayOverscaled && {
                                            "& .react-pdf__Page__canvas": {
                                                width: `${pdfDisplayWidth}px !important`,
                                                height: "auto !important",
                                            },
                                        }),
                                    },
                                }}
                            >
                                {pdfPasswordAsk ? (
                                    <Box
                                        component="form"
                                        onSubmit={(event: React.FormEvent) => {
                                            event.preventDefault();
                                            submitPdfPassword();
                                        }}
                                        sx={{ display: "flex", flexDirection: "column", gap: 2, width: "min(360px, 100%)", m: "auto", p: 4, backgroundColor: "white", borderRadius: 2 }}
                                    >
                                        <Typography variant="h6" color={pdfPasswordAsk === "wrong" ? "error" : "text.primary"}>
                                            {pdfPasswordAsk === "wrong" ? t.pdfPasswordWrong : t.pdfPasswordNeeded}
                                        </Typography>
                                        <TextField
                                            type="password"
                                            label={t.pdfPassword}
                                            size="small"
                                            autoFocus
                                            autoComplete="off"
                                            value={pdfPasswordInput}
                                            onChange={(event) => setPdfPasswordInput(event.target.value)}
                                        />
                                        <Button type="submit" variant="contained" disabled={!pdfPasswordInput}>
                                            {t.open}
                                        </Button>
                                    </Box>
                                ) : (
                                <Document
                                    file={fileUrl}
                                    onPassword={handlePdfPassword}
                                    onLoadSuccess={onDocumentLoadSuccess}
                                    onLoadError={(error) => {
                                        console.error("PDF 로드 오류:", error);
                                        setLoading(false);
                                        setError(t.pdfLoadFailed);
                                    }}
                                    // 문서를 여는 동안(주소로 여는 PDF 는 필요한 부분을 받는 동안) 가운데 돌아가는 표시(0.2.44) — 전에는 다 받은 뒤 열어 숨겨 두었다.
                                    loading={
                                        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", width: viewerSize.width || "100%", height: viewerSize.height || 400 }}>
                                            <CircularProgress size={40} sx={{ color: "grey.400" }} />
                                        </Box>
                                    }
                                    error={
                                        <Box sx={{ textAlign: "center", p: 4 }}>
                                            <Typography color="error" variant="h6" sx={{ mb: 2 }}>
                                                {t.pdfCannotLoad}
                                            </Typography>
                                            <Typography variant="body2" sx={{ color: "grey.400" }}>
                                                {t.downloadToCheck}
                                            </Typography>
                                        </Box>
                                    }
                                    options={pdfOptions}
                                >
                                    <Page
                                        pageNumber={pageNumber}
                                        width={pdfRenderWidth} // 뷰어 크기에 맞춘 실제 렌더 해상도(CSS 확대 아님)
                                        // 사용자가 회전하지 않았으면 넘기지 않는다. 넘기면 PDF 자체 회전값을
                                        // 덮어써, 로드 완료 전 첫 렌더에서 세로/가로가 잘못 잡힌다.
                                        rotate={rotation === 0 ? undefined : effectivePdfRotation}
                                        loading={<div style={{ display: "none" }} />} // 페이지 로딩 표시 숨김
                                        renderAnnotationLayer={false} // 드래그와 충돌 방지
                                        renderTextLayer={false} // 드래그와 충돌 방지
                                        onLoadSuccess={onPageLoadSuccess} // 페이지 로드 시 방향성 검사
                                        // 새 배율의 canvas 가 실제로 그려진 시점 — 이때 스크롤 앵커 복원 + 미리보기 해제
                                        onRenderSuccess={handlePageRenderSuccess}
                                        // 렌더 실패 시에도 같은 복원을 태워 스냅샷/숨김이 영영 안 걷히는 것을 방지
                                        // (취소(Abort)는 react-pdf 가 삼키고 새 렌더가 이어지므로 여기 안 온다)
                                        onRenderError={handlePageRenderSuccess}
                                    />
                                </Document>
                                )}
                            </Box>
                        </Box>
                        {/* 모바일: 페이지 썸네일을 왼쪽 드로어로 표시(헤더 메뉴 아이콘 토글).
                        fullScreen Dialog(zIndex modal) 위에 뜨도록 zIndex 를 한 단계 올린다. */}
                        {isMobile && (
                            <Drawer
                                anchor="left"
                                open={thumbnailDrawerOpen}
                                onClose={() => setThumbnailDrawerOpen(false)}
                                sx={{ zIndex: (theme) => theme.zIndex.modal + 2 }}
                            >
                                {renderPdfThumbnails()}
                            </Drawer>
                        )}
                    </>
                );

            case "text":
            case "code":
                return (
                    <Box
                        sx={{
                            width: "100%",
                            height: "calc(100vh - 60px)",
                            display: "flex",
                            flexDirection: "column",
                        }}
                    >
                        {textContent ? (
                            <Box
                                sx={{
                                    flex: 1,
                                    height: "100%",
                                    overflow: "hidden",
                                }}
                            >
                                <Editor
                                    height="100%"
                                    language={getEditorLanguage(file.name)}
                                    value={textContent}
                                    theme="vs-dark"
                                    loading={false}
                                    options={{
                                        readOnly: true,
                                        domReadOnly: true, // DOM 레벨에서도 읽기 전용으로 설정
                                        minimap: { enabled: true },
                                        scrollBeyondLastLine: false,
                                        automaticLayout: true,
                                        folding: true,
                                        foldingHighlight: false, // 폴딩 하이라이트 비활성화
                                        formatOnPaste: true,
                                        formatOnType: true,
                                        wordWrap: "on",
                                        lineNumbers: "on",
                                        lineNumbersMinChars: 4, // 라인 번호 영역 최소 너비
                                        glyphMargin: false, // 글리프 마진 비활성화로 공간 절약
                                        renderLineHighlight: "none", // 라인 하이라이트 제거
                                        renderWhitespace: "selection",
                                        fontFamily: "'Roboto', 'Monaco', 'Menlo', 'Ubuntu Mono', monospace",
                                        fontSize: textFontSize,
                                        lineHeight: Math.round(textFontSize * 1.5),
                                        scrollbar: {
                                            vertical: "auto",
                                            horizontal: "auto",
                                        },
                                        // 라인 번호와 내용 사이 구분선 스타일
                                        lineDecorationsWidth: 10, // 라인 데코레이션 영역 너비
                                    }}
                                    onMount={(editor, _monaco) => {
                                        // 읽기 전용 모드에서 에러 메시지 억제
                                        editor.onDidAttemptReadOnlyEdit(() => {
                                            // 아무것도 하지 않음 (에러 메시지 표시 안함)
                                        });

                                        // 라인 번호와 내용 영역 사이에 구분선 추가
                                        const editorElement = editor.getDomNode();
                                        if (editorElement) {
                                            const style = document.createElement("style");
                                            style.textContent = `
                                                .monaco-editor .margin-view-overlays {
                                                    border-right: 1px solid #3c3c3c;
                                                }
                                                .monaco-editor.vs-dark .margin-view-overlays {
                                                    border-right: 1px solid #3c3c3c;
                                                }
                                                .monaco-editor.vs .margin-view-overlays {
                                                    border-right: 1px solid #d4d4d4;
                                                }
                                                .monaco-editor .view-lines {
                                                    padding-left: 15px !important;
                                                }
                                                .monaco-editor .monaco-editor-background {
                                                    padding-left: 15px !important;
                                                }
                                                .monaco-editor .view-line {
                                                    padding-left: 0 !important;
                                                }
                                                .monaco-editor .cursor {
                                                    margin-left: 15px !important;
                                                }
                                                .monaco-editor .cursors-layer {
                                                    padding-left: 15px !important;
                                                }
                                                .monaco-editor .overlay.cursor-layer {
                                                    padding-left: 15px !important;
                                                }
                                            `;
                                            editorElement.appendChild(style);
                                        }
                                    }}
                                />
                            </Box>
                        ) : (
                            <Box
                                sx={{
                                    height: "100%",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                <Typography color="text.secondary">{t.cannotReadFile}</Typography>
                            </Box>
                        )}
                    </Box>
                );

            case "html":
                return (
                    <Box
                        sx={{
                            width: "100%",
                            // 명시 높이가 없으면 내부 height:100% → Monaco height:100% 가 기준을 잃고
                            // 소스코드 모드 에디터가 얇은 띠로 붕괴한다 — 다른 타입과 같은 고정 높이를 준다.
                            height: "calc(100vh - 60px)",
                            overflow: "hidden",
                            borderRadius: 1,
                        }}
                    >
                        {htmlContent ? (
                            <Box
                                sx={{
                                    width: "100%",
                                    height: "100%",
                                    display: "flex",
                                    flexDirection: "column",
                                }}
                            >
                                {/* HTML 뷰 모드 전환 버튼 */}
                                <Box
                                    sx={{
                                        display: "flex",
                                        gap: 1,
                                        p: 1,
                                        borderBottom: "1px solid",
                                        borderColor: "grey.300",
                                        backgroundColor: "grey.50",
                                    }}
                                >
                                    <Button
                                        variant={htmlViewMode === "preview" ? "contained" : "outlined"}
                                        size="small"
                                        onClick={() => setHtmlViewMode("preview")}
                                    >
                                        {t.htmlPreview}
                                    </Button>
                                    <Button
                                        variant={htmlViewMode === "source" ? "contained" : "outlined"}
                                        size="small"
                                        onClick={() => setHtmlViewMode("source")}
                                    >
                                        {t.htmlSource}
                                    </Button>
                                </Box>

                                {/* HTML 콘텐츠 */}
                                {htmlViewMode === "preview" ? (
                                    <Box
                                        sx={{
                                            flex: 1,
                                            overflow: "auto",
                                            backgroundColor: "white",
                                            border: "1px solid",
                                            borderColor: "grey.300",
                                            fontSize: `${textFontSize}px`,
                                            p: 2,
                                        }}
                                        dangerouslySetInnerHTML={{ __html: htmlContent }}
                                    />
                                ) : (
                                    <Box
                                        sx={{
                                            flex: 1,
                                            height: "100%",
                                            overflow: "hidden",
                                        }}
                                    >
                                        <Editor
                                            height="100%"
                                            language="html"
                                            value={htmlContent}
                                            theme="vs-dark"
                                            options={{
                                                readOnly: true,
                                                domReadOnly: true, // DOM 레벨에서도 읽기 전용으로 설정
                                                minimap: { enabled: true },
                                                scrollBeyondLastLine: false,
                                                automaticLayout: true,
                                                folding: true,
                                                foldingHighlight: false, // 폴딩 하이라이트 비활성화
                                                wordWrap: "on",
                                                lineNumbers: "on",
                                                lineNumbersMinChars: 4, // 라인 번호 영역 최소 너비
                                                glyphMargin: false, // 글리프 마진 비활성화로 공간 절약
                                                renderLineHighlight: "none", // 라인 하이라이트 제거
                                                renderWhitespace: "selection",
                                                fontFamily: "'Roboto', 'Monaco', 'Menlo', 'Ubuntu Mono', monospace",
                                                fontSize: textFontSize,
                                                lineHeight: Math.round(textFontSize * 1.5),
                                                scrollbar: {
                                                    vertical: "auto",
                                                    horizontal: "auto",
                                                },
                                                // 라인 번호와 내용 사이 구분선 스타일
                                                lineDecorationsWidth: 10, // 라인 데코레이션 영역 너비
                                            }}
                                            onMount={(editor, _monaco) => {
                                                // 읽기 전용 모드에서 에러 메시지 억제
                                                editor.onDidAttemptReadOnlyEdit(() => {
                                                    // 아무것도 하지 않음 (에러 메시지 표시 안함)
                                                });

                                                // 라인 번호와 내용 영역 사이에 구분선 추가
                                                const editorElement = editor.getDomNode();
                                                if (editorElement) {
                                                    const style = document.createElement("style");
                                                    style.textContent = `
                                                        .monaco-editor .margin-view-overlays {
                                                            border-right: 1px solid #3c3c3c;
                                                        }
                                                        .monaco-editor.vs-dark .margin-view-overlays {
                                                            border-right: 1px solid #3c3c3c;
                                                        }
                                                        .monaco-editor.vs .margin-view-overlays {
                                                            border-right: 1px solid #d4d4d4;
                                                        }
                                                        .monaco-editor .view-lines {
                                                            padding-left: 15px !important;
                                                        }
                                                        .monaco-editor .monaco-editor-background {
                                                            padding-left: 15px !important;
                                                        }
                                                        .monaco-editor .view-line {
                                                            padding-left: 0 !important;
                                                        }
                                                        .monaco-editor .cursor {
                                                            margin-left: 15px !important;
                                                        }
                                                        .monaco-editor .cursors-layer {
                                                            padding-left: 15px !important;
                                                        }
                                                        .monaco-editor .overlay.cursor-layer {
                                                            padding-left: 15px !important;
                                                        }
                                                    `;
                                                    editorElement.appendChild(style);
                                                }
                                            }}
                                        />
                                    </Box>
                                )}
                            </Box>
                        ) : (
                            <Box
                                sx={{
                                    backgroundColor: "white",
                                    p: 2,
                                    borderRadius: 1,
                                    border: "1px solid",
                                    borderColor: "grey.300",
                                    minHeight: "400px",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                <Typography color="text.secondary">{t.cannotReadHtml}</Typography>
                            </Box>
                        )}
                    </Box>
                );

            case "video":
                return (
                    <Box
                        className="draggable-scroll"
                        onMouseDown={(e) => {
                            const element = e.currentTarget;
                            handleMouseDown(e, element);
                        }}
                        sx={{
                            display: "flex",
                            justifyContent: "center",
                            alignItems: "center",
                            minHeight: 400,
                            height: "100%",
                            backgroundColor: "#000",
                            overflow: "auto",
                        }}
                    >
                        <video
                            src={fileUrl}
                            controls
                            style={{
                                maxWidth: "100%",
                                maxHeight: "70vh",
                                transform: `scale(${scale}) rotate(${rotation}deg)`,
                                transition: "transform 0.3s ease",
                                pointerEvents: scale > 1 ? "none" : "auto", // 확대 시에만 드래그 가능
                            }}
                        >
                            {t.videoUnsupported}
                        </video>
                    </Box>
                );

            case "spreadsheet":
                return (
                    <Box
                        sx={{
                            width: "100%",
                            height: "calc(100vh - 60px)", // 전체 높이에서 헤더 높이 제외
                            display: "flex",
                            flexDirection: "column",
                            overflow: "hidden",
                        }}
                    >
                        {/* 스프레드시트 데이터 */}
                        {spreadsheetData.length > 0 || worksheetLoading || styledBook ? (
                            <Box
                                sx={{
                                    flex: 1,
                                    position: "relative",
                                    overflow: "scroll", // 가로세로 스크롤 활성화
                                    backgroundColor: "white",
                                    minHeight: "400px", // 최소 높이 확보
                                    minWidth: "100%", // 최소 너비 확보
                                    // 스크롤바 스타일 커스터마이징 (더 큰 스크롤바로 조작성 향상)
                                    "&::-webkit-scrollbar": {
                                        width: "18px",
                                        height: "18px",
                                    },
                                    "&::-webkit-scrollbar-track": {
                                        backgroundColor: "#f1f1f1",
                                        borderRadius: "10px",
                                    },
                                    "&::-webkit-scrollbar-thumb": {
                                        backgroundColor: "#888",
                                        borderRadius: "10px",
                                        border: "2px solid #f1f1f1",
                                        "&:hover": {
                                            backgroundColor: "#555",
                                        },
                                    },
                                    "&::-webkit-scrollbar-corner": {
                                        backgroundColor: "#f1f1f1",
                                    },
                                }}
                            >
                                {/* 서식을 살린 표(.xlsx, exceljs) — 칸 서식은 칸마다 인라인, 엑셀 같은 눈금선 · 열 머리 · 줄 번호는 여기서. */}
                                {styledBook ? (
                                    <Box
                                        sx={{
                                            minWidth: "max-content",
                                            "& table.fv-xl": { borderCollapse: "collapse", tableLayout: "fixed", fontSize: "13px", fontFamily: "Calibri, 'Malgun Gothic', sans-serif", color: "#000" },
                                            "& table.fv-xl td": { border: "1px solid #e2e2e2", px: "4px", py: 0, overflow: "hidden", textOverflow: "clip", verticalAlign: "bottom", lineHeight: 1.3 },
                                            "& table.fv-xl th": { bgcolor: "#f3f3f3", border: "1px solid #d0d0d0", color: "#555", fontWeight: 400, fontSize: "12px", textAlign: "center", p: 0, position: "sticky", zIndex: 1 },
                                            "& table.fv-xl thead th": { top: 0, zIndex: 2, height: "22px" },
                                            "& table.fv-xl th.fv-xl-row": { left: 0 },
                                            "& table.fv-xl th.fv-xl-corner": { left: 0, top: 0, zIndex: 3 },
                                        }}
                                        dangerouslySetInnerHTML={{ __html: styledBook.html[selectedWorksheet] || "" }}
                                    />
                                ) : null}
                                {!styledBook && spreadsheetData.length > 0 && (
                                    <Box
                                        sx={{
                                            minWidth: "max-content", // 콘텐츠 너비에 맞게 확장
                                            minHeight: "max-content", // 콘텐츠 높이에 맞게 확장
                                        }}
                                    >
                                        <Spreadsheet data={spreadsheetData} darkMode={false} />
                                    </Box>
                                )}
                                {/* 워크시트 전환 로딩 - 절대 위치로 중앙 배치 */}
                                {worksheetLoading && (
                                    <Box
                                        sx={{
                                            position: "absolute",
                                            top: 0,
                                            left: 0,
                                            right: 0,
                                            bottom: 0,
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "center",
                                            backgroundColor: "rgba(255, 255, 255, 0.8)",
                                            zIndex: 1000,
                                        }}
                                    >
                                        <LoadingProgress
                                            visible={loadingVisible}
                                            exitDelay={200}
                                            fadeoutDuration={300}
                                            onComplete={handleWorksheetLoadingComplete}
                                        />
                                    </Box>
                                )}
                            </Box>
                        ) : (
                            <Box
                                sx={{
                                    flex: 1,
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                <Typography color="text.secondary">
                                    {t.spreadsheetFailed}
                                </Typography>
                            </Box>
                        )}

                        {/* 워크시트 탭 - 하단으로 이동 */}
                        {worksheetNames.length > 1 && (
                            <Box
                                sx={{
                                    borderTop: 1,
                                    borderColor: "divider",
                                    backgroundColor: "#e0e0e0",
                                    padding: "0 8px 8px 8px",
                                }}
                            >
                                <Tabs
                                    value={selectedWorksheet}
                                    onChange={(_, newValue) => handleWorksheetChange(newValue)}
                                    variant="scrollable"
                                    scrollButtons="auto"
                                    sx={{
                                        minHeight: "36px",
                                        "& .MuiTabs-flexContainer": {
                                            gap: "6px",
                                        },
                                        "& .MuiTabs-indicator": {
                                            display: "none", // 기본 indicator 숨김
                                        },
                                        "& .MuiTab-root": {
                                            minHeight: "32px",
                                            fontSize: "0.875rem",
                                            textTransform: "none",
                                            padding: "6px 16px",
                                            margin: "0",
                                            backgroundColor: "white",
                                            border: "1px solid #d0d0d0",
                                            borderRadius: "0 0 4px 4px",
                                            color: "#666",
                                            minWidth: "80px",
                                            transition: "all 0.2s ease",
                                            "&:hover": {
                                                backgroundColor: "#f8f8f8",
                                                color: "#333",
                                            },
                                            "&.Mui-selected": {
                                                backgroundColor: "primary.main",
                                                color: "white",
                                                border: "1px solid",
                                                borderColor: "primary.dark",
                                                fontWeight: 600,
                                                "&:hover": {
                                                    backgroundColor: "primary.dark",
                                                },
                                            },
                                        },
                                    }}
                                >
                                    {worksheetNames.map((sheetName) => (
                                        <Tab key={sheetName} label={sheetName} value={sheetName} />
                                    ))}
                                </Tabs>
                            </Box>
                        )}
                    </Box>
                );

            case "audio":
                return (
                    <Box
                        sx={{
                            display: "flex",
                            justifyContent: "center",
                            alignItems: "center",
                            minHeight: 400,
                            height: "100%",
                            backgroundColor: "#000",
                            flexDirection: "column",
                        }}
                    >
                        <Typography variant="h6" sx={{ mb: 2, color: "grey.300" }}>
                            {file.name}
                        </Typography>
                        <audio
                            src={fileUrl}
                            controls
                            style={{
                                width: "100%",
                                maxWidth: "500px",
                            }}
                        >
                            {t.audioUnsupported}
                        </audio>
                    </Box>
                );

            case "cad":
                // 도면은 소비처 칸이 그린다 — 칸을 안 준 앱은 아래 "미리보기 없음" 으로 떨어진다(0.2.46).
                if (renderCad) {
                    return cadBlob ? <Box sx={{ width: "100%", height: bodyHeight, backgroundColor: "#000" }}>{renderCad({ blob: cadBlob, file, height: bodyHeight })}</Box> : null;
                }
            // falls through
            default:
                return (
                    <Box
                        display="flex"
                        justifyContent="center"
                        alignItems="center"
                        minHeight={400}
                        flexDirection="column"
                    >
                        <Typography variant="h6" color="text.secondary">
                            {t.unsupported}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                            {t.downloadToCheck}
                        </Typography>
                    </Box>
                );
        }
    };

    // 검은 바탕에서 보는 종류(사진·PDF·영상·소리)는 내용 영역 자체를 처음부터 검게 둔다(0.2.14).
    // 내용은 파일을 다 받은 뒤에야 그려지는데, 그 전에는 영역이 비어 창의 흰 바탕이 드러났다 — 열 때마다 흰 화면이 번쩍이고,
    // 창이 흐려지며 뜨고 닫히는 동안 뒤 화면(썸네일 목록)이 그 위로 비쳐 보였다. 닫히는 동안에는 파일이 이미 비워져 있어 마지막 값을 쓴다.
    if (file) lastDarkRef.current = ["image", "pdf", "video", "audio", "cad"].includes(resolveFileType(file.name || "", detectedMime));
    const darkContent = lastDarkRef.current;

    // PDF 페이지 이동 ‹ n › — 기본은 머리줄, pageNavPosition="below" 면 머리줄 아래 줄로 내린다(0.2.25).
    const pageNavBelow = pageNavPosition === "below";
    const pageNav = (
        <Box sx={{ display: "flex", alignItems: "center", gap: isMobile ? 0 : 0.5 }}>
                            {/* disabled 버튼은 이벤트가 없어 Tooltip 이 직접 못 붙는다 — span 으로 감싼다. */}
                            <Tooltip title={t.prevPage}>
                                <span style={{ display: "inline-flex" }}>
                                    <IconButton
                                        onClick={goToPrevPage}
                                        disabled={pageNumber <= 1}
                                        size="medium"
                                        sx={{
                                            color: "grey.300",
                                            "&:hover": {
                                                color: "white",
                                                backgroundColor: "rgba(255, 255, 255, 0.08)",
                                                transform: "scale(1.1)",
                                            },
                                            // MUI 기본 disabled 색은 검정 계열이라 어두운 헤더에서 안 보여
                                            // 버튼이 사라진 것처럼 보인다 — 흐린 흰색으로 항상 보이게 한다.
                                            // (hover 뒤에 둬서 터치 탭 후 남는 hover 잔상보다 우선)
                                            "&.Mui-disabled": { color: "rgba(255, 255, 255, 0.3)" },
                                            transition: "all 0.2s ease-in-out",
                                        }}
                                    >
                                        <KeyboardArrowLeftIcon />
                                    </IconButton>
                                </span>
                            </Tooltip>
                            <Typography
                                variant="body2"
                                sx={{
                                    minWidth: isMobile ? "auto" : "80px",
                                    textAlign: "center",
                                    color: "white",
                                    px: isMobile ? 0.5 : 1,
                                    fontSize: isMobile ? "1.05rem" : undefined,
                                    fontWeight: isMobile ? 600 : undefined,
                                    whiteSpace: "nowrap",
                                }}
                            >
                                {isNarrow && !pageNavBelow ? pageNumber : `${pageNumber} / ${numPages}`}
                            </Typography>
                            <Tooltip title={t.nextPage}>
                                <span style={{ display: "inline-flex" }}>
                                    <IconButton
                                        onClick={goToNextPage}
                                        disabled={pageNumber >= (numPages ?? 0)}
                                        size="medium"
                                        sx={{
                                            color: "grey.300",
                                            "&:hover": {
                                                color: "white",
                                                backgroundColor: "rgba(255, 255, 255, 0.08)",
                                                transform: "scale(1.1)",
                                            },
                                            // 위 이전 페이지 버튼과 동일 — 어두운 배경에서도 흐리게 보이는 비활성색
                                            "&.Mui-disabled": { color: "rgba(255, 255, 255, 0.3)" },
                                            transition: "all 0.2s ease-in-out",
                                        }}
                                    >
                                        <KeyboardArrowRightIcon />
                                    </IconButton>
                                </span>
                            </Tooltip>
                        </Box>
    );
    /** 본문 높이 — 머리줄(60) + 아래 줄(있으면 44) 을 뺀다 */
    const floating = chrome === "floating";
    const bodyHeight = floating ? "100vh" : show.pageNav && pageNavBelow && fileType === "pdf" && numPages ? "calc(100vh - 104px)" : "calc(100vh - 60px)";
    /** 떠 있는 단추 공통 — 반투명 검정 동그라미(0.2.27, chrome="floating") */
    const floatBtnSx = {
        position: "fixed",
        zIndex: 10,
        width: 40,
        height: 40,
        color: "white",
        backgroundColor: "rgba(0, 0, 0, 0.42)",
        backdropFilter: "blur(4px)",
        "&:hover": { backgroundColor: "rgba(0, 0, 0, 0.6)" },
    } as const;
    /** 떠 있는 꼴의 n/m — PDF(여러 쪽)를 보고 있으면 쪽, 그 밖은 파일 순번(밀어서 넘기는 것과 같은 단위다) */
    const floatCount = fileType === "pdf" && numPages && numPages > 1 ? `${pageNumber}/${numPages}` : fileList.length > 1 ? `${fileIndex + 1}/${fileList.length}` : "";
    const canPrev = fileIndex > 0 || (fileType === "pdf" && pageNumber > 1);
    const canNext = (fileList.length > 1 && fileIndex < fileList.length - 1) || (fileType === "pdf" && !!numPages && pageNumber < numPages);

    return (
        <Dialog
            open={open}
            onClose={handleClose}
            maxWidth="lg"
            fullScreen
            // 폰에서는 흐려지며 뜨지 않고 오른쪽에서 밀려 들어온다(0.2.17) — 다른 전체 화면 창과 같은 움직임이고,
            // 반투명으로 겹치는 동안 뒤 화면과 섞여 깜박이는 일이 없다.
            {...(isMobile ? { TransitionComponent: SlideLeft } : {})}
            // 닫힘 효과가 끝난 뒤에 상태를 비운다(위 resetViewState).
            TransitionProps={{ onExited: resetViewState }}
            // (0.2.18~0.2.20 에서 넣었던 "뒤 막을 검게" · "같은 층 유지" 는 0.2.21 에서 걷어냈다. 깜박임의 원인은 뷰어가 아니라
            // 밑에 겹겹이 깔린 창들이 그래픽 메모리를 다 써서 맨 위 창의 조각이 늦게 그려지는 것이었고(재현으로 확인), 그것은 소비처가
            // 가려진 창을 그리기에서 빼서 푼다. 뷰어 쪽에서 가리던 것은 증상만 덮었고, 층을 하나 더 붙들어 오히려 메모리를 더 썼다.)
        >
            {/* 떠 있는 꼴(chrome="floating", 0.2.27) — 머리줄 없이 뒤로(왼쪽 위) · [‹ n/m ›](오른쪽 위, 0.2.28)만. 사진 갤러리처럼 본문이 화면을 다 쓴다 */}
            {floating && (
                <>
                    {show.close && (
                        <IconButton aria-label={t.back} onClick={handleClose} sx={{ ...floatBtnSx, top: "calc(10px + var(--file-viewer-safe-top, env(safe-area-inset-top, 0px)))", left: 10 }}>
                            <ArrowBackIcon />
                        </IconButton>
                    )}
                    {/* n/m 과 좌우 화살표는 위쪽 오른쪽에 한 묶음 — 가운데 양옆에 두면 그림을 가렸다(0.2.28, artrict 사용자 지적).
                        끝에 닿은 쪽 화살표는 숨기지 않고 흐리게 둔다(묶음 자리가 흔들리지 않게). */}
                    {(floatCount || (show.fileNav && (canPrev || canNext))) && (
                        <Box
                            sx={{
                                position: "fixed",
                                zIndex: 10,
                                top: "calc(10px + var(--file-viewer-safe-top, env(safe-area-inset-top, 0px)))",
                                right: 10,
                                height: 40,
                                display: "flex",
                                alignItems: "center",
                                borderRadius: 999,
                                color: "white",
                                backgroundColor: "rgba(0, 0, 0, 0.42)",
                                backdropFilter: "blur(4px)",
                                userSelect: "none",
                            }}
                        >
                            {show.fileNav && (
                                <IconButton
                                    aria-label={fileType === "pdf" && pageNumber > 1 ? t.prevPage : t.prevFile}
                                    onClick={goPrev}
                                    disabled={!canPrev}
                                    sx={{ width: 40, height: 40, color: "white", "&.Mui-disabled": { color: "rgba(255,255,255,0.35)" } }}
                                >
                                    <KeyboardArrowLeftIcon sx={{ fontSize: 26 }} />
                                </IconButton>
                            )}
                            {floatCount && (
                                <Box component="span" sx={{ px: show.fileNav ? 1 : 1.5, fontSize: "1rem", fontWeight: 700, fontVariantNumeric: "tabular-nums" }} /* 0.2.29 — 글자 0.85 → 1rem, 화살표와 사이 2px → 8px */>
                                    {floatCount}
                                </Box>
                            )}
                            {show.fileNav && (
                                <IconButton
                                    aria-label={fileType === "pdf" && numPages && pageNumber < numPages ? t.nextPage : t.nextFile}
                                    onClick={goNext}
                                    disabled={!canNext}
                                    sx={{ width: 40, height: 40, color: "white", "&.Mui-disabled": { color: "rgba(255,255,255,0.35)" } }}
                                >
                                    <KeyboardArrowRightIcon sx={{ fontSize: 26 }} />
                                </IconButton>
                            )}
                        </Box>
                    )}
                </>
            )}
            {/* 떠 있는 꼴에서는 머리줄을 아예 그리지 않는다 — sx 로 숨기면 소비처 테마의 Dialog 재정의(.MuiDialogTitle-root { display: flex })가 이겼다(artrict 에서 실측) */}
            {!floating && (
            <DialogTitle
                sx={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    backgroundColor: "grey.800",
                    color: "white",
                    height: "60px",
                    // 본문 높이 계산(calc(100vh - 60px))의 기준 — 전역 리셋(CssBaseline) 없이
                    // content-box 로 렌더되면 패딩만큼 60px 를 넘어 하단(시트 탭 등)이 잘린다.
                    boxSizing: "border-box",
                    userSelect: "none",
                    // 모바일: 좌우 패딩을 줄여 메뉴 아이콘/닫기 버튼을 화면 끝 가까이 둔다.
                    // 오른쪽은 16 — 8 은 닫기 버튼이 화면 끝에 붙어 보였다(0.2.10).
                    pl: isMobile ? 1 : 3,
                    pr: isMobile ? 2 : 3,
                }}
                onContextMenu={(e) => e.preventDefault()} // 우클릭 방지
            >
                {/* 헤더 왼쪽: 메뉴(모바일 — 썸네일 드로어) + 페이지 네비게이션. */}
                <Box
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: isNarrow ? 0.35 : 1,
                        flexShrink: 0,
                        "& .MuiSvgIcon-root": { fontSize: isMobile ? "1.7rem" : undefined },
                    }}
                >
                    {/* 폰에서는 왼쪽 끝에 뒤로가기를 둔다(0.2.22) — 오른쪽에서 밀려 들어오는 전체 화면 창은 왼쪽 위 ← 로 돌아가는 것이 손에 익은 자리다. 오른쪽 ✕ 는 폰에서 뺀다(0.2.23). */}
                    {isMobile && show.close ? (
                        <IconButton
                            onClick={handleClose}
                            aria-label={t.back}
                            size="medium"
                            sx={{ color: "grey.300", "&:hover": { color: "white", backgroundColor: "rgba(255, 255, 255, 0.08)" } }}
                        >
                            <ArrowBackIcon />
                        </IconButton>
                    ) : null}
                    {/* 다중 파일 탐색 — ◀ n/m ▶ (여러 파일을 넘겨받았을 때만) */}
                    {show.fileNav && fileList.length > 1 ? (
                        <Box sx={{ display: "flex", alignItems: "center", gap: isMobile ? 0 : 0.5 }}>
                            <Tooltip title={t.prevFile}>
                                <span style={{ display: "inline-flex" }}>
                                    <IconButton
                                        onClick={() => moveToFile(fileIndex - 1)}
                                        disabled={fileIndex <= 0}
                                        size="medium"
                                        sx={{
                                            color: "grey.300",
                                            "&:hover": { color: "white", backgroundColor: "rgba(255, 255, 255, 0.08)" },
                                            "&.Mui-disabled": { color: "rgba(255, 255, 255, 0.3)" },
                                        }}
                                    >
                                        <KeyboardArrowLeftIcon />
                                    </IconButton>
                                </span>
                            </Tooltip>
                            <Typography variant="body2" sx={{ color: "grey.300", minWidth: 40, textAlign: "center", userSelect: "none" }}>
                                {fileIndex + 1} / {fileList.length}
                            </Typography>
                            <Tooltip title={t.nextFile}>
                                <span style={{ display: "inline-flex" }}>
                                    <IconButton
                                        onClick={() => moveToFile(fileIndex + 1)}
                                        disabled={fileIndex >= fileList.length - 1}
                                        size="medium"
                                        sx={{
                                            color: "grey.300",
                                            "&:hover": { color: "white", backgroundColor: "rgba(255, 255, 255, 0.08)" },
                                            "&.Mui-disabled": { color: "rgba(255, 255, 255, 0.3)" },
                                        }}
                                    >
                                        <KeyboardArrowRightIcon />
                                    </IconButton>
                                </span>
                            </Tooltip>
                        </Box>
                    ) : null}
                    {show.pageList && isMobile && fileType === "pdf" && numPages ? (
                        <Tooltip title={t.pageList}>
                            <IconButton
                                onClick={() => setThumbnailDrawerOpen((prev) => !prev)}
                                size="medium"
                                sx={{ color: "grey.300", "&:hover": { color: "white" } }}
                            >
                                <MenuIcon />
                            </IconButton>
                        </Tooltip>
                    ) : null}
                    {show.pageNav && fileType === "pdf" && numPages && !pageNavBelow ? pageNav : null}
                </Box>
                {/* 파일 아이콘 + 이름 — sm 이하에서는 숨긴다(공간 확보). flexGrow 스페이서는 유지해 툴바를 오른쪽에 붙인다. */}
                <Box
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        flexGrow: 1,
                        mr: isNarrow ? 0 : 2,
                        overflow: "hidden",
                    }}
                >
                    {!isNarrow && show.fileName && (
                        <Box
                            sx={{
                                display: "flex",
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 1.5,
                                fontSize: "1rem",
                            }}
                        >
                            {getFileIcon(fileType, file.name)}
                            {file.name}
                        </Box>
                    )}
                </Box>

                {/* 툴바 — sm 이하에서 아이콘 간격을 좁힌다. */}
                <Box
                    className="toolbar"
                    sx={{
                        display: "flex",
                        flexDirection: "row",
                        alignItems: "center",
                        // 좁은 폭에서도 아이콘 사이를 띄운다(0.2.9) — 0.35 는 버튼끼리 붙어 잘못 누르기 쉬웠다.
                        gap: isNarrow ? 1.25 : 1,
                        // 모바일도 버튼을 메뉴로 접지 않고 헤더에 늘어놓는다(0.2.8) — 좁은 폭에서는 글리프·여백을 줄여 한 줄에 들어가게 한다.
                        "& .MuiSvgIcon-root": { fontSize: isNarrow ? "1.45rem" : isMobile ? "1.7rem" : undefined },
                        "& .MuiIconButton-root": isNarrow ? { p: 0.75 } : {},
                        // 터치 기기는 탭한 뒤 hover 가 남아 버튼 뒤에 원(hover 배경)이 굳어 보였다(0.2.10).
                        // 마우스가 없는 기기에서만 hover·포커스 배경과 확대를 끈다 — 데스크톱 마우스 호버는 그대로다.
                        "@media (hover: none)": {
                            "& .MuiIconButton-root:hover, & .MuiIconButton-root.Mui-focusVisible": {
                                backgroundColor: "transparent",
                                transform: "none",
                            },
                        },
                    }}
                >
                    {/* 페이지 네비게이션은 헤더 왼쪽(메뉴 옆)으로 이동, 세로 구분선 제거.
                        ⚠️ 확대/축소(+/-) 버튼은 모바일에서 핀치 줌이 되는 타입(이미지·PDF)만 숨긴다.
                        텍스트/HTML/코드/스프레드시트는 핀치가 없으므로 숨기면 확대 수단이 통째로 사라진다. */}
                    {(fileType === "image" ||
                        fileType === "pdf" ||
                        fileType === "text" ||
                        fileType === "html" ||
                        fileType === "code" ||
                        fileType === "spreadsheet") && (
                        <>
                            {show.zoom && !(isMobile && (fileType === "image" || fileType === "pdf")) && (
                                <>
                                    <Tooltip title={t.zoomIn}>
                                        <IconButton
                                            onClick={handleZoomIn}
                                            size="medium"
                                            sx={{
                                                color: "grey.300",
                                                "&:hover": {
                                                    color: "white",
                                                    backgroundColor: "rgba(255, 255, 255, 0.08)",
                                                    transform: "scale(1.1)",
                                                },
                                                transition: "all 0.2s ease-in-out",
                                            }}
                                        >
                                            <AddIcon />
                                        </IconButton>
                                    </Tooltip>
                                    <Tooltip title={t.zoomOut}>
                                        <IconButton
                                            onClick={handleZoomOut}
                                            size="medium"
                                            sx={{
                                                color: "grey.300",
                                                "&:hover": {
                                                    color: "white",
                                                    backgroundColor: "rgba(255, 255, 255, 0.08)",
                                                    transform: "scale(1.1)",
                                                },
                                                transition: "all 0.2s ease-in-out",
                                            }}
                                        >
                                            <RemoveIcon />
                                        </IconButton>
                                    </Tooltip>
                                </>
                            )}
                            {show.fit && (!isMobile || fileType === "image" || fileType === "pdf") && (
                                <Tooltip title={t.fitToScreen}>
                                    <IconButton
                                        onClick={handleFitScreen}
                                        size="medium"
                                        sx={{
                                            color: "grey.300",
                                            "&:hover": {
                                                color: "white",
                                                backgroundColor: "rgba(255, 255, 255, 0.08)",
                                                transform: "scale(1.1)",
                                            },
                                            transition: "all 0.2s ease-in-out",
                                        }}
                                    >
                                        <FitScreenIcon />
                                    </IconButton>
                                </Tooltip>
                            )}
                            {/* 이미지와 PDF 파일일 때만 회전 버튼 표시(모바일도 헤더에 둔다). */}
                            {show.rotate && (fileType === "image" || fileType === "pdf") && (
                                <>
                                    <Tooltip title={t.rotateLeft}>
                                        <IconButton
                                            data-viewer-action="rotate-left"
                                            onClick={handleRotateLeft}
                                            size="medium"
                                            sx={{
                                                color: "grey.300",
                                                "&:hover": {
                                                    color: "white",
                                                    backgroundColor: "rgba(255, 255, 255, 0.08)",
                                                    transform: "scale(1.1)",
                                                },
                                                transition: "all 0.2s ease-in-out",
                                            }}
                                        >
                                            <RotateLeftIcon />
                                        </IconButton>
                                    </Tooltip>
                                    <Tooltip title={t.rotateRight}>
                                        <IconButton
                                            data-viewer-action="rotate-right"
                                            onClick={handleRotateRight}
                                            size="medium"
                                            sx={{
                                                color: "grey.300",
                                                "&:hover": {
                                                    color: "white",
                                                    backgroundColor: "rgba(255, 255, 255, 0.08)",
                                                    transform: "scale(1.1)",
                                                },
                                                transition: "all 0.2s ease-in-out",
                                            }}
                                        >
                                            <RotateRightIcon />
                                        </IconButton>
                                    </Tooltip>
                                </>
                            )}
                        </>
                    )}

                    {/* 다운로드 — 데스크톱·모바일 모두 헤더에. */}
                    {show.download && (
                        <Tooltip title={t.download}>
                            <IconButton
                                onClick={handleDownload}
                                size="medium"
                                sx={{
                                    color: "grey.300",
                                    "&:hover": {
                                        color: "white",
                                        backgroundColor: "rgba(255, 255, 255, 0.08)",
                                        transform: "scale(1.1)",
                                    },
                                    transition: "all 0.2s ease-in-out",
                                }}
                            >
                                <DownloadIcon />
                            </IconButton>
                        </Tooltip>
                    )}

                    {/* 인쇄 — 다운로드 옆(0.2.32). 찍을 수 있는 미리보기일 때만. */}
                    {show.print && canPrint && (
                        <Tooltip title={t.print}>
                            <IconButton
                                onClick={handlePrint}
                                disabled={printing}
                                size="medium"
                                sx={{
                                    color: "grey.300",
                                    "&:hover": {
                                        color: "white",
                                        backgroundColor: "rgba(255, 255, 255, 0.08)",
                                        transform: "scale(1.1)",
                                    },
                                    transition: "all 0.2s ease-in-out",
                                }}
                            >
                                <PrintIcon />
                            </IconButton>
                        </Tooltip>
                    )}

                    {/* 공유 — 기기가 파일 공유를 지원하거나 앱이 onShare 를 줄 때만. */}
                    {show.share && canShare && (
                        <Tooltip title={t.share}>
                            <IconButton
                                onClick={() => void handleShare()}
                                size="medium"
                                sx={{
                                    color: "grey.300",
                                    "&:hover": {
                                        color: "white",
                                        backgroundColor: "rgba(255, 255, 255, 0.08)",
                                        transform: "scale(1.1)",
                                    },
                                    transition: "all 0.2s ease-in-out",
                                }}
                            >
                                <ShareIcon />
                            </IconButton>
                        </Tooltip>
                    )}

                    {/* 폰에서는 왼쪽의 ← 가 닫기다(0.2.23) — 같은 일을 하는 단추를 양 끝에 둘 까닭이 없다. */}
                    {isMobile || !show.close ? null : (
                        <Tooltip title={t.close}>
                            <IconButton
                                onClick={handleClose}
                                size="medium"
                                sx={{
                                    color: "grey.300",
                                    "&:hover": {
                                        color: "white",
                                        backgroundColor: "rgba(255, 255, 255, 0.08)",
                                        transform: "scale(1.1)",
                                    },
                                    transition: "all 0.2s ease-in-out",
                                }}
                            >
                                <CloseIcon />
                            </IconButton>
                        </Tooltip>
                    )}
                </Box>
            </DialogTitle>
            )}
            {/* PDF 페이지 이동을 머리줄 아래 한 줄로 내린 경우(pageNavPosition="below") — 머리줄이 다른 단추로 찬 좁은 화면용 */}
            {!floating && show.pageNav && pageNavBelow && fileType === "pdf" && numPages ? (
                <Box
                    sx={{
                        height: "44px",
                        boxSizing: "border-box",
                        display: "flex",
                        justifyContent: "center",
                        alignItems: "center",
                        backgroundColor: "grey.900",
                        borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                        userSelect: "none",
                        flexShrink: 0,
                    }}
                    onContextMenu={(e) => e.preventDefault()}
                >
                    {pageNav}
                </Box>
            ) : null}
            {/* 다중 파일 — 본문 좌우 오버레이 화살표(데스크톱). 모바일은 내용을 가리지 않게 하단 바로 대신한다. */}
            {!floating && show.fileNav && !isMobile && fileList.length > 1 && fileIndex > 0 ? (
                <IconButton
                    aria-label={t.prevFile}
                    onClick={() => moveToFile(fileIndex - 1)}
                    sx={{
                        position: "fixed",
                        left: 12,
                        top: "50%",
                        transform: "translateY(-50%)",
                        zIndex: 10,
                        color: "white",
                        backgroundColor: "rgba(0, 0, 0, 0.35)",
                        "&:hover": { backgroundColor: "rgba(0, 0, 0, 0.55)" },
                        // 0.2.42 — 44 → 56px, 화살표 30 → 40px(업무함 새 창 뷰어에서 작다는 지적).
                        width: 56,
                        height: 56,
                    }}
                >
                    <KeyboardArrowLeftIcon sx={{ fontSize: 40 }} />
                </IconButton>
            ) : null}
            {!floating && show.fileNav && !isMobile && fileList.length > 1 && fileIndex < fileList.length - 1 ? (
                <IconButton
                    aria-label={t.nextFile}
                    onClick={() => moveToFile(fileIndex + 1)}
                    sx={{
                        position: "fixed",
                        right: 12,
                        top: "50%",
                        transform: "translateY(-50%)",
                        zIndex: 10,
                        color: "white",
                        backgroundColor: "rgba(0, 0, 0, 0.35)",
                        "&:hover": { backgroundColor: "rgba(0, 0, 0, 0.55)" },
                        // 0.2.42 — 44 → 56px, 화살표 30 → 40px(업무함 새 창 뷰어에서 작다는 지적).
                        width: 56,
                        height: 56,
                    }}
                >
                    <KeyboardArrowRightIcon sx={{ fontSize: 40 }} />
                </IconButton>
            ) : null}

            <DialogContent
                sx={{
                    p: "0 !important",
                    overflow: "hidden",
                    userSelect: "none",
                    ...(darkContent ? { backgroundColor: "#000" } : {}),
                }}
                onContextMenu={(e) => e.preventDefault()}
            >
                {/* 넘김 효과 층(0.2.52) — 넘길 때만 옮기고 평소에는 변환을 걸지 않는다(사진 확대 층과 겹치지 않게) */}
                <Box ref={slideRef} sx={{ width: "100%", height: "100%" }}>
                    {renderFileContent()}
                </Box>
            </DialogContent>

            {/* 묶음 썸네일 줄(0.2.41) — 지금 파일이 묶음(group)이면 그 묶음 사진을 아래에 늘어놓고, 누르면 그 사진으로 간다. */}
            {groupIndices.length > 1 ? (
                <Box
                    ref={groupStripRef}
                    sx={{
                        flexShrink: 0,
                        display: "flex",
                        justifyContent: "safe center",
                        gap: 0.75,
                        px: 1.5,
                        py: 1,
                        overflowX: "auto",
                        backgroundColor: "#111",
                        borderTop: "1px solid rgba(255,255,255,0.08)",
                    }}
                >
                    {groupIndices.map((index) => {
                        const item = fileList[index];
                        const src = String(item?.thumbUrl || item?.previewUrl || item?.url || "");
                        const active = index === fileIndex;
                        return (
                            <Box
                                key={index}
                                component="button"
                                type="button"
                                data-active={active ? "true" : undefined}
                                aria-label={item?.name}
                                aria-current={active ? "true" : undefined}
                                onClick={() => moveToFile(index)}
                                sx={{
                                    flexShrink: 0,
                                    width: 56,
                                    height: 56,
                                    p: 0,
                                    border: active ? "2px solid #fff" : "2px solid transparent",
                                    borderRadius: 1,
                                    overflow: "hidden",
                                    cursor: "pointer",
                                    backgroundColor: "#222",
                                    opacity: active ? 1 : 0.6,
                                    "&:hover": { opacity: 1 },
                                }}
                            >
                                {src ? <Box component="img" src={src} alt="" draggable={false} sx={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} /> : null}
                            </Box>
                        );
                    })}
                </Box>
            ) : null}

            {/* Ctrl+C 이미지 복사 결과 안내 */}
            <Snackbar
                open={Boolean(copyNotice)}
                autoHideDuration={2000}
                onClose={() => setCopyNotice("")}
                anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
                message={copyNotice}
                sx={{ "& .MuiSnackbarContent-message": { fontSize: "0.95rem" } }}
            />
        </Dialog>
    );
};

export default FileViewer;
