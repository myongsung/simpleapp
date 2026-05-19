import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import { toByteArray } from 'base64-js';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import * as Sharing from 'expo-sharing';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  StatusBar as NativeStatusBar,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  RecordingPresets,
  type RecordingOptions,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { strToU8, zipSync } from 'fflate';

const RECORDING_DIR_NAME = 'evidence-recordings';
const RECORDING_INDEX_NAME = 'index.json';
const APP_SETTINGS_NAME = 'settings.json';
const logoSource = require('./assets/roozi-logo.png');

type Screen = 'home' | 'archive' | 'package' | 'lawyerChat' | 'settings';
type CaptureMode = 'audio' | 'photo' | 'memo';
type EvidenceKind = 'audio' | 'photo' | 'memo';
type KindFilter = '전체' | EvidenceKind;
type OneTapState = 'ready' | 'recording' | 'sealing' | 'sealed';
type EvidenceStatus =
  | 'recording'
  | 'sealed'
  | 'export_ready'
  | 'exported'
  | 'submitted'
  | 'delete_requested';
type EvidenceCategory =
  | '민원'
  | '학부모'
  | '교권보호'
  | '폭언'
  | '협박'
  | '반복민원'
  | '업무방해'
  | '미분류';
type CategoryFilter = '전체' | EvidenceCategory;
type EvidenceEventType =
  | 'RECORDING_STARTED'
  | 'PHOTO_CAPTURED'
  | 'MEMO_CAPTURED'
  | 'ORIGINAL_SAVED'
  | 'HASH_CREATED'
  | 'SEALED'
  | 'PACKAGE_CREATED'
  | 'EXPORTED'
  | 'SUBMITTED'
  | 'DELETE_REQUESTED'
  | 'MEMO_UPDATED'
  | 'TAGS_UPDATED';

type EvidenceRecord = {
  id: string;
  evidenceNo: string;
  kind: EvidenceKind;
  originalUri: string;
  packageUri?: string;
  fileName: string;
  mimeType: string;
  createdAt: string;
  endedAt: string;
  sealedAt: string;
  durationMillis: number;
  sizeBytes: number;
  originalSha256: string;
  manifestSha256: string;
  packageSha256?: string;
  previousRecordHash?: string;
  lastEventHash?: string;
  status: EvidenceStatus;
  category: EvidenceCategory;
  serverTransferred: false;
  transcriptSource: 'none';
  memo?: string;
  participantsMemo?: string;
  locationMemo?: string;
  subjectName?: string;
  subjectNames?: string[];
  situationTags?: string[];
  taggedAt?: string;
  exportedAt?: string;
  submittedAt?: string;
  submissionId?: string;
  discardRequestedAt?: string;
};

type EvidenceEvent = {
  id: string;
  recordId: string;
  type: EvidenceEventType;
  at: string;
  actor: 'system' | 'device-user';
  payload?: Record<string, unknown>;
  previousEventHash?: string;
  eventHash: string;
};

type CalendarDay = {
  key: string;
  day: number;
  count: number;
  inMonth: boolean;
};

type AppSettings = {
  subjectRoster: string[];
};

type LawyerChatAttachment = {
  kind: EvidenceKind | 'report';
  name: string;
  uri: string;
  meta: string;
};

type LawyerChatMessage = {
  id: string;
  role: 'advisor' | 'user';
  text: string;
  at: string;
  attachments?: LawyerChatAttachment[];
  attachmentName?: string;
  attachmentUri?: string;
  attachmentMeta?: string;
};

const situationTagOptions = [
  '고성',
  '폭언',
  '협박',
  '반복요구',
  '수업방해',
  '업무외요구',
  '개인정보',
  '촬영고지',
];

const voiceRecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64000,
  android: {
    ...RecordingPresets.HIGH_QUALITY.android,
  },
  ios: {
    ...RecordingPresets.HIGH_QUALITY.ios,
  },
  web: {
    ...RecordingPresets.HIGH_QUALITY.web,
    bitsPerSecond: 64000,
  },
} satisfies RecordingOptions;

const tokens = {
  colors: {
    background: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceMuted: '#F7F6FB',
    textPrimary: '#4B4563',
    textSecondary: '#7C748D',
    textTertiary: '#B2ABBD',
    primary: '#7567E8',
    primarySoft: '#F0EEFF',
    danger: '#DE6F91',
    dangerSoft: '#FFF3F7',
    dangerBorder: '#F3D2DE',
    success: '#2DA86F',
    successSoft: '#EAF7F1',
    border: '#E9E5EF',
    divider: '#DDD7E8',
    segment: '#F8F6FA',
    shadow: '#7A70D7',
    audio: '#E77B9B',
    audioSoft: '#FFF4F7',
    audioBorder: '#F5D7E2',
    photo: '#8D7BEA',
    photoSoft: '#F4F1FF',
    photoBorder: '#DDD7F6',
    memo: '#6CC7E6',
    memoSoft: '#F0FAFD',
    memoBorder: '#D6EEF6',
    memoStrong: '#3BAFD0',
    accentPink: '#E98AA8',
    accentSky: '#7CCFE8',
    ink: '#7567E8',
    onDarkSecondary: '#E8E4F0',
  },
  spacing: {
    4: 4,
    8: 8,
    12: 12,
    16: 16,
    20: 20,
    24: 24,
    32: 32,
  },
  radius: {
    10: 10,
    14: 14,
    18: 18,
    24: 24,
    30: 30,
  },
  shadow: {
    card: {
      shadowColor: '#8A7CFF',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.05,
      shadowRadius: 18,
      elevation: 1,
    },
    floating: {
      shadowColor: '#7C65F2',
      shadowOffset: { width: 0, height: 18 },
      shadowOpacity: 0.16,
      shadowRadius: 30,
      elevation: 8,
    },
  },
  typography: {
    title: {
      fontSize: 25,
      lineHeight: 33,
      fontWeight: '800' as const,
      letterSpacing: 0,
    },
    heading: {
      fontSize: 20,
      lineHeight: 28,
      fontWeight: '800' as const,
      letterSpacing: 0,
    },
    subheading: {
      fontSize: 16,
      lineHeight: 24,
      fontWeight: '700' as const,
      letterSpacing: 0,
    },
    body: {
      fontSize: 14,
      lineHeight: 22,
      fontWeight: '600' as const,
      letterSpacing: 0,
    },
    caption: {
      fontSize: 12,
      lineHeight: 17,
      fontWeight: '600' as const,
      letterSpacing: 0,
    },
  },
};

const androidStatusBarInset =
  Platform.OS === 'android' ? NativeStatusBar.currentHeight ?? 0 : 0;
const topSystemInset = Platform.OS === 'android' ? androidStatusBarInset + 8 : 0;
const bottomSystemInset = Platform.OS === 'android' ? 36 : 12;
const floatingNavHeight = 66;
const floatingNavContentInset = bottomSystemInset + floatingNavHeight + 30;

const modePresentation: Record<
  CaptureMode,
  {
    eyebrow: string;
    icon: string;
    label: string;
    readyText: string;
    detail: string;
    hintTitle: string;
    hintBody: string;
  }
> = {
  audio: {
    eyebrow: 'VOICE',
    icon: 'REC',
    label: '녹음',
    readyText: '민원 방어 기록 시작',
    detail: '녹음 원본 · 시간 · 해시',
    hintTitle: '녹음 기록',
    hintBody: '상황 중에는 입력하지 않아도 됩니다. 종료하면 원본이 자동 봉인됩니다.',
  },
  photo: {
    eyebrow: 'PHOTO',
    icon: 'CAM',
    label: '사진',
    readyText: '사진 찍고 증거 봉인',
    detail: '사진 원본 · 해시 · 보관 이력',
    hintTitle: '사진 기록',
    hintBody: '촬영이 끝나면 사진 원본, 촬영 시각, 해시, 제출 패키지가 자동 생성됩니다.',
  },
  memo: {
    eyebrow: 'MEMO',
    icon: 'TXT',
    label: '메모',
    readyText: '메모 증거 봉인',
    detail: '메모 원본 · 해시 · 보관 이력',
    hintTitle: '메모 기록',
    hintBody: '짧게 적어도 괜찮습니다. 저장 즉시 원문과 보관 이력이 함께 남습니다.',
  },
};

function twoDigits(value: number) {
  return value.toString().padStart(2, '0');
}

function formatDuration(durationMillis: number) {
  const totalSeconds = Math.max(0, Math.floor(durationMillis / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${twoDigits(minutes)}:${twoDigits(seconds)}`;
}

function formatReportDuration(durationMillis: number) {
  const totalSeconds = Math.max(0, Math.floor(durationMillis / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}분 ${seconds}초`;
}

function formatDateTime(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}.${twoDigits(date.getMonth() + 1)}.${twoDigits(
    date.getDate()
  )} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

function formatTime(value: string) {
  const date = new Date(value);
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}:${twoDigits(
    date.getSeconds()
  )}`;
}

function formatShortDate(value: string) {
  const date = new Date(value);
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${twoDigits(date.getHours())}:${twoDigits(
    date.getMinutes()
  )}`;
}

function dateKeyFor(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

function monthKeyFor(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}`;
}

function shiftMonthKey(monthKey: string, amount: number) {
  const [year, month] = monthKey.split('-').map(Number);
  const next = new Date(year, month - 1 + amount, 1);
  return monthKeyFor(next);
}

function formatMonthKey(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number);
  return `${year}년 ${month}월`;
}

function buildCalendarDays(monthKey: string, countsByDate: Record<string, number>) {
  const [year, month] = monthKey.split('-').map(Number);
  const firstDay = new Date(year, month - 1, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const cellCount = Math.max(35, Math.ceil((startOffset + daysInMonth) / 7) * 7);

  return Array.from({ length: cellCount }, (_, index) => {
    const day = index - startOffset + 1;
    const inMonth = day >= 1 && day <= daysInMonth;
    const key = inMonth ? `${monthKey}-${twoDigits(day)}` : `${monthKey}-empty-${index}`;

    return {
      key,
      day,
      inMonth,
      count: inMonth ? countsByDate[key] ?? 0 : 0,
    } satisfies CalendarDay;
  });
}

function formatFileSize(bytes: number) {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function fileExtensionForUri(uri: string) {
  const cleanUri = uri.split('?')[0] ?? uri;
  const extension = cleanUri.match(/\.[a-z0-9]+$/i)?.[0];
  return extension ?? '.m4a';
}

function fileExtensionForMimeType(mimeType?: string) {
  if (!mimeType) {
    return null;
  }

  if (mimeType.includes('png')) {
    return '.png';
  }

  if (mimeType.includes('heic')) {
    return '.heic';
  }

  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) {
    return '.jpg';
  }

  if (mimeType.includes('plain')) {
    return '.txt';
  }

  return null;
}

function mimeTypeForUri(uri: string) {
  const lowerUri = uri.toLowerCase();

  if (lowerUri.endsWith('.jpg') || lowerUri.endsWith('.jpeg')) {
    return 'image/jpeg';
  }

  if (lowerUri.endsWith('.png')) {
    return 'image/png';
  }

  if (lowerUri.endsWith('.heic')) {
    return 'image/heic';
  }

  if (lowerUri.endsWith('.txt')) {
    return 'text/plain';
  }

  if (lowerUri.endsWith('.webm')) {
    return 'audio/webm';
  }

  if (lowerUri.endsWith('.wav')) {
    return 'audio/wav';
  }

  return 'audio/m4a';
}

function recordKindLabel(kind: EvidenceKind) {
  if (kind === 'photo') {
    return '사진';
  }

  if (kind === 'memo') {
    return '메모';
  }

  return '녹음';
}

function recordOriginalLabel(record: EvidenceRecord) {
  if (record.kind === 'photo') {
    return '사진 원본';
  }

  if (record.kind === 'memo') {
    return '메모 원본';
  }

  return '녹음 원본';
}

function recordEventTypeForKind(kind: EvidenceKind): EvidenceEventType {
  if (kind === 'photo') {
    return 'PHOTO_CAPTURED';
  }

  if (kind === 'memo') {
    return 'MEMO_CAPTURED';
  }

  return 'RECORDING_STARTED';
}

function evidenceNoFromDate(value: string) {
  const date = new Date(value);
  return `RV-${date.getFullYear()}${twoDigits(date.getMonth() + 1)}${twoDigits(
    date.getDate()
  )}-${twoDigits(date.getHours())}${twoDigits(date.getMinutes())}${twoDigits(
    date.getSeconds()
  )}`;
}

function sortRecords(records: EvidenceRecord[]) {
  return [...records].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

function recordStatusLabel(record: EvidenceRecord) {
  if (record.status === 'delete_requested') {
    return '폐기 요청';
  }

  if (record.status === 'submitted') {
    return '사용자 제출 표시';
  }

  if (record.status === 'exported') {
    return '공유 완료';
  }

  if (record.status === 'export_ready') {
    return '제출 패키지 준비';
  }

  return '원본 봉인 완료';
}

function arrayBufferToHex(buffer: ArrayBuffer) {
  return [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function hashStringSha256(value: string) {
  return await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value);
}

async function hashBytesSha256(bytes: Uint8Array) {
  const stableBytes = new Uint8Array(bytes);
  const digest = await Crypto.digest(
    Crypto.CryptoDigestAlgorithm.SHA256,
    stableBytes as unknown as BufferSource
  );
  return arrayBufferToHex(digest);
}

async function hashFileSha256(file: File) {
  return await hashBytesSha256(await file.bytes());
}

async function ensureRecordingStorage() {
  const directory = new Directory(Paths.document, RECORDING_DIR_NAME);

  if (!directory.exists) {
    directory.create({ idempotent: true, intermediates: true });
  }

  return directory;
}

function getCapsuleDirectory(evidenceNo: string) {
  return new Directory(Paths.document, RECORDING_DIR_NAME, evidenceNo);
}

function getCapsuleFile(record: EvidenceRecord, name: string) {
  return new File(getCapsuleDirectory(record.evidenceNo), name);
}

function getSettingsFile(directory: Directory) {
  return new File(directory, APP_SETTINGS_NAME);
}

function writeTextFile(directory: Directory, name: string, contents: string) {
  const file = new File(directory, name);

  if (!file.exists) {
    file.create({ overwrite: true });
  }

  file.write(contents);
  return file;
}

function writeBytesFile(directory: Directory, name: string, contents: Uint8Array) {
  const file = new File(directory, name);

  if (!file.exists) {
    file.create({ overwrite: true });
  }

  file.write(contents);
  return file;
}

function parseSubjectRoster(value: string) {
  const seen = new Set<string>();

  return value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter((item) => {
      if (!item || seen.has(item)) {
        return false;
      }

      seen.add(item);
      return true;
    });
}

function uniqueTextItems(items: Array<string | undefined | null>) {
  const seen = new Set<string>();

  return items
    .map((item) => item?.trim() ?? '')
    .filter((item) => {
      if (!item || seen.has(item)) {
        return false;
      }

      seen.add(item);
      return true;
    });
}

function subjectNamesFor(record: Pick<EvidenceRecord, 'subjectName' | 'subjectNames'>) {
  return uniqueTextItems([
    ...(Array.isArray(record.subjectNames) ? record.subjectNames : []),
    record.subjectName,
  ]);
}

function createTagsPayload(record: EvidenceRecord) {
  const subjectNames = subjectNamesFor(record);

  return {
    subjectName: subjectNames[0] ?? null,
    subjectNames,
    situationTags: record.situationTags ?? [],
    taggedAt: record.taggedAt ?? null,
  };
}

async function readTextFile(file: File) {
  if (!file.exists) {
    return '';
  }

  return await file.text();
}

async function readRecordIndex() {
  const directory = await ensureRecordingStorage();
  const indexFile = new File(directory, RECORDING_INDEX_NAME);

  if (!indexFile.exists) {
    return [];
  }

  const raw = await indexFile.text();
  const parsed = JSON.parse(raw) as Array<Partial<EvidenceRecord> & { uri?: string }>;

  return sortRecords(
    parsed
      .filter((record) => record.id && (record.originalUri || record.uri))
      .map((record) => ({
        id: record.id!,
        evidenceNo: record.evidenceNo ?? `RV-${record.id!.slice(0, 8)}-${record.id!.slice(8, 14)}`,
        kind: record.kind ?? 'audio',
        originalUri: record.originalUri ?? record.uri!,
        packageUri: record.packageUri,
        fileName: record.fileName ?? 'original.m4a',
        mimeType: record.mimeType ?? 'audio/m4a',
        createdAt: record.createdAt ?? new Date().toISOString(),
        endedAt: record.endedAt ?? record.createdAt ?? new Date().toISOString(),
        sealedAt: record.sealedAt ?? record.createdAt ?? new Date().toISOString(),
        durationMillis: record.durationMillis ?? 0,
        sizeBytes: record.sizeBytes ?? 0,
        originalSha256: record.originalSha256 ?? 'legacy-not-generated',
        manifestSha256: record.manifestSha256 ?? 'legacy-not-generated',
        packageSha256: record.packageSha256,
        previousRecordHash: record.previousRecordHash,
        lastEventHash: record.lastEventHash,
        status: record.status ?? 'sealed',
        category: record.category ?? '미분류',
        serverTransferred: false,
        transcriptSource: 'none',
        memo: record.memo,
        participantsMemo: record.participantsMemo,
        locationMemo: record.locationMemo,
        subjectName: record.subjectName,
        subjectNames: uniqueTextItems([
          ...(Array.isArray(record.subjectNames) ? record.subjectNames : []),
          record.subjectName,
        ]),
        situationTags: Array.isArray(record.situationTags) ? record.situationTags : [],
        taggedAt: record.taggedAt,
        exportedAt: record.exportedAt,
        submittedAt: record.submittedAt,
        submissionId: record.submissionId,
        discardRequestedAt: record.discardRequestedAt,
      }))
  );
}

async function readAppSettings() {
  const directory = await ensureRecordingStorage();
  const settingsFile = getSettingsFile(directory);

  if (!settingsFile.exists) {
    return { subjectRoster: [] } satisfies AppSettings;
  }

  try {
    const parsed = JSON.parse(await settingsFile.text()) as Partial<AppSettings>;
    return {
      subjectRoster: Array.isArray(parsed.subjectRoster)
        ? parsed.subjectRoster.filter((name): name is string => typeof name === 'string')
        : [],
    } satisfies AppSettings;
  } catch {
    return { subjectRoster: [] } satisfies AppSettings;
  }
}

async function writeAppSettings(settings: AppSettings) {
  const directory = await ensureRecordingStorage();
  const settingsFile = getSettingsFile(directory);

  if (!settingsFile.exists) {
    settingsFile.create({ overwrite: true });
  }

  settingsFile.write(JSON.stringify(settings, null, 2));
}

async function writeRecordIndex(records: EvidenceRecord[]) {
  const directory = await ensureRecordingStorage();
  const indexFile = new File(directory, RECORDING_INDEX_NAME);

  if (!indexFile.exists) {
    indexFile.create({ overwrite: true });
  }

  indexFile.write(JSON.stringify(sortRecords(records), null, 2));
}

async function createEvidenceEvent(input: {
  recordId: string;
  type: EvidenceEventType;
  at: string;
  actor?: EvidenceEvent['actor'];
  payload?: Record<string, unknown>;
  previousEventHash?: string;
}) {
  const baseEvent = {
    id: Crypto.randomUUID(),
    recordId: input.recordId,
    type: input.type,
    at: input.at,
    actor: input.actor ?? 'system',
    payload: input.payload,
    previousEventHash: input.previousEventHash,
  };
  const eventHash = await hashStringSha256(JSON.stringify(baseEvent));

  return {
    ...baseEvent,
    eventHash,
  } satisfies EvidenceEvent;
}

async function appendEvidenceEvent(
  record: EvidenceRecord,
  type: EvidenceEventType,
  payload?: Record<string, unknown>,
  actor: EvidenceEvent['actor'] = 'system'
) {
  const directory = getCapsuleDirectory(record.evidenceNo);
  const eventsFile = new File(directory, 'events.jsonl');
  const event = await createEvidenceEvent({
    recordId: record.id,
    type,
    at: new Date().toISOString(),
    actor,
    payload,
    previousEventHash: record.lastEventHash,
  });
  const currentLog = await readTextFile(eventsFile);
  const nextLog = `${currentLog}${JSON.stringify(event)}\n`;

  writeTextFile(directory, 'events.jsonl', nextLog);

  return event;
}

function createManifest(record: EvidenceRecord) {
  return {
    evidenceVersion: 1,
    id: record.id,
    evidenceNo: record.evidenceNo,
    kind: record.kind,
    fileName: record.fileName,
    mimeType: record.mimeType,
    createdAt: record.createdAt,
    endedAt: record.endedAt,
    sealedAt: record.sealedAt,
    durationMillis: record.durationMillis,
    sizeBytes: record.sizeBytes,
    originalSha256: record.originalSha256,
    manifestSha256: record.manifestSha256,
    previousRecordHash: record.previousRecordHash,
    serverTransferred: false,
    transcriptSource: 'none',
    originalEdited: false,
    tags: createTagsPayload(record),
    appName: Application.applicationName ?? 'Roozi Cozy Evidence Seal',
    appVersion: Application.nativeApplicationVersion ?? 'expo-dev',
    appBuild: Application.nativeBuildVersion ?? 'expo-dev',
  };
}

function createReportText(record: EvidenceRecord, eventsText: string) {
  const events = eventsText
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line) as EvidenceEvent;
      } catch {
        return null;
      }
    })
    .filter(Boolean) as EvidenceEvent[];
  const eventLines = events
    .map((event) => `- ${formatTime(event.at)} ${event.type}`)
    .join('\n');

  return [
    '루지코지 증거 보존 리포트',
    '',
    '증거번호',
    record.evidenceNo,
    '',
    '기록 생성 시각',
    `${formatDateTime(record.createdAt)} KST`,
    '',
    '기록 유형',
    recordKindLabel(record.kind),
    '',
    '기록 종료 시각',
    `${formatDateTime(record.endedAt)} KST`,
    '',
    '봉인 시각',
    `${formatDateTime(record.sealedAt)} KST`,
    '',
    record.kind === 'audio' ? '녹음 길이' : '기록 길이',
    record.kind === 'audio' ? formatReportDuration(record.durationMillis) : '해당 없음',
    '',
    `${recordOriginalLabel(record)} 파일명`,
    record.fileName,
    '',
    '원본 파일 크기',
    formatFileSize(record.sizeBytes),
    '',
    '원본 SHA-256',
    record.originalSha256,
    '',
    'Manifest SHA-256',
    record.manifestSha256,
    '',
    '서버 전송 여부',
    '없음',
    '',
    '전사 사용 여부',
    '없음',
    '',
    '원본 편집 여부',
    '없음',
    '',
    '현재 상태',
    recordStatusLabel(record),
    '',
    '주체 태그',
    subjectNamesFor(record).join(', ') || '[미지정]',
    '',
    '상황 태그',
    record.situationTags?.length ? record.situationTags.join(', ') : '[미지정]',
    '',
    '보관 이력',
    eventLines || '- 기록 없음',
    '',
    '사용자 메모',
    record.memo || '[사용자 메모 없음]',
    '',
    '주의',
    '본 리포트는 원본 파일, 생성 시각, 해시, 보관 이력 정리를 돕기 위한 자료입니다.',
    '앱은 법적 판단을 대신하지 않습니다.',
    '',
  ].join('\n');
}

function safeReportName(value: string) {
  const safeName = value.replace(/[^a-zA-Z0-9가-힣_-]/g, '_').replace(/_+/g, '_');
  return safeName || 'untagged';
}

function createSubjectReportText(subject: string, subjectRecords: EvidenceRecord[]) {
  const sortedRecords = sortRecords(subjectRecords);
  const kindSummary = [
    `녹음 ${sortedRecords.filter((record) => record.kind === 'audio').length}개`,
    `사진 ${sortedRecords.filter((record) => record.kind === 'photo').length}개`,
    `메모 ${sortedRecords.filter((record) => record.kind === 'memo').length}개`,
  ].join(' · ');
  const recordLines = sortedRecords
    .map((record, index) => {
      const tags = record.situationTags?.length ? record.situationTags.join(', ') : '미지정';
      const memo = (record.memo ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 100);

      return [
        `${index + 1}. ${formatDateTime(record.createdAt)} · ${recordKindLabel(
          record.kind
        )} · ${record.evidenceNo}`,
        `   상황 태그: ${tags}`,
        `   원본 SHA-256: ${record.originalSha256}`,
        `   메모: ${memo || '[사용자 메모 없음]'}`,
      ].join('\n');
    })
    .join('\n\n');

  return [
    '루지코지 주체별 증거 보고서',
    '',
    '주체',
    subject,
    '',
    '생성 시각',
    `${formatDateTime(new Date().toISOString())} KST`,
    '',
    '기록 수',
    `${sortedRecords.length}개`,
    '',
    '유형 요약',
    kindSummary,
    '',
    '총 원본 용량',
    formatFileSize(sortedRecords.reduce((sum, record) => sum + record.sizeBytes, 0)),
    '',
    '서버 전송 여부',
    '없음',
    '',
    '원본 편집 여부',
    '없음',
    '',
    '기록 목록',
    recordLines || '[기록 없음]',
    '',
    '주의',
    '본 보고서는 선택한 주체에 태깅된 기록을 한곳에 정리한 자료입니다.',
    '앱은 법적 판단을 대신하지 않습니다.',
    '',
  ].join('\n');
}

function createSubjectChatSummary(subject: string, subjectRecords: EvidenceRecord[]) {
  const sortedRecords = sortRecords(subjectRecords);
  const kindSummary = [
    `녹음 ${sortedRecords.filter((record) => record.kind === 'audio').length}`,
    `사진 ${sortedRecords.filter((record) => record.kind === 'photo').length}`,
    `메모 ${sortedRecords.filter((record) => record.kind === 'memo').length}`,
  ].join(' · ');
  const recordLines = sortedRecords
    .map((record, index) => {
      const subjects = subjectNamesFor(record).join(', ') || subject;
      const tags = record.situationTags?.length ? record.situationTags.join(', ') : '미지정';
      const memo =
        (record.memo ?? '').replace(/\s+/g, ' ').trim().slice(0, 180) ||
        '사용자 메모 없음';

      return [
        `${index + 1}. ${formatShortDate(record.createdAt)} · ${recordKindLabel(
          record.kind
        )}`,
        `증거번호: ${record.evidenceNo}`,
        `주체: ${subjects}`,
        `상황 태그: ${tags}`,
        `메모: ${memo}`,
        `해시: ${record.originalSha256.slice(0, 18)}...`,
      ].join('\n');
    })
    .join('\n\n');

  return [
    `${subject} 자문 검토 요청`,
    '',
    `기록: ${sortedRecords.length}개`,
    `유형: ${kindSummary}`,
    `용량: ${formatFileSize(sortedRecords.reduce((sum, record) => sum + record.sizeBytes, 0))}`,
    '',
    '증거 목록',
    recordLines || '기록 없음',
  ].join('\n');
}

function attachmentIconLabel(kind: LawyerChatAttachment['kind']) {
  if (kind === 'audio') {
    return 'A';
  }

  if (kind === 'photo') {
    return 'P';
  }

  if (kind === 'memo') {
    return 'M';
  }

  return 'R';
}

function createLawyerAttachments(
  subject: string,
  reportFile: File,
  subjectRecords: EvidenceRecord[]
) {
  const sortedRecords = sortRecords(subjectRecords);
  const reportAttachment: LawyerChatAttachment = {
    kind: 'report',
    name: `${subject} 보고서.txt`,
    uri: reportFile.uri,
    meta: `${sortedRecords.length}개 기록 · 보고서 원문`,
  };
  const originalAttachments = sortedRecords.map((record) => ({
    kind: record.kind,
    name: `${record.evidenceNo} · ${recordOriginalLabel(record)}`,
    uri: record.originalUri,
    meta: `${recordKindLabel(record.kind)} 원본 · ${formatFileSize(record.sizeBytes)} · ${formatShortDate(
      record.createdAt
    )}`,
  })) satisfies LawyerChatAttachment[];

  return [reportAttachment, ...originalAttachments];
}

async function writeReportAndPackage(record: EvidenceRecord) {
  const directory = getCapsuleDirectory(record.evidenceNo);
  const originalFile = new File(record.originalUri);
  const manifestFile = getCapsuleFile(record, 'manifest.json');
  const originalShaFile = getCapsuleFile(record, 'original.sha256');
  const eventsFile = getCapsuleFile(record, 'events.jsonl');
  const noteFile = getCapsuleFile(record, 'user-note.txt');
  const eventsText = await readTextFile(eventsFile);
  const reportText = createReportText(record, eventsText);
  const tagsText = JSON.stringify(createTagsPayload(record), null, 2);

  writeTextFile(directory, 'report.txt', reportText);
  writeTextFile(directory, 'tags.json', tagsText);

  if (!noteFile.exists) {
    writeTextFile(directory, 'user-note.txt', record.memo ?? '');
  }

  const zipBytes = zipSync(
    {
      [`${record.evidenceNo}/${record.fileName}`]: await originalFile.bytes(),
      [`${record.evidenceNo}/manifest.json`]: strToU8(await manifestFile.text()),
      [`${record.evidenceNo}/original.sha256`]: strToU8(await originalShaFile.text()),
      [`${record.evidenceNo}/events.jsonl`]: strToU8(eventsText),
      [`${record.evidenceNo}/report.txt`]: strToU8(reportText),
      [`${record.evidenceNo}/tags.json`]: strToU8(tagsText),
      [`${record.evidenceNo}/user-note.txt`]: strToU8(await readTextFile(noteFile)),
    },
    { level: 0 }
  );
  const packageFile = writeBytesFile(directory, `${record.evidenceNo}-package.zip`, zipBytes);
  const packageSha256 = await hashFileSha256(packageFile);

  return {
    packageUri: packageFile.uri,
    packageSha256,
  };
}

async function createEvidenceCapsule(input: {
  kind: EvidenceKind;
  sourceUri?: string;
  sourceText?: string;
  sourceBytes?: Uint8Array;
  durationMillis?: number;
  startedAt: string;
  stoppedAt: string;
  sourceFileName?: string;
  mimeType?: string;
  initialMemo?: string;
  previousRecordHash?: string;
  onStep: (step: string) => void;
}) {
  const rootDirectory = await ensureRecordingStorage();
  const id = input.startedAt.replace(/[-:.TZ]/g, '');
  const baseEvidenceNo = evidenceNoFromDate(input.startedAt);
  let evidenceNo = baseEvidenceNo;
  let capsuleDirectory = new Directory(rootDirectory, evidenceNo);
  let duplicateCount = 2;

  while (capsuleDirectory.exists) {
    evidenceNo = `${baseEvidenceNo}-${duplicateCount}`;
    capsuleDirectory = new Directory(rootDirectory, evidenceNo);
    duplicateCount += 1;
  }

  capsuleDirectory.create({ idempotent: true, intermediates: true });

  const sourceExtension =
    fileExtensionForMimeType(input.mimeType) ??
    (input.sourceFileName ? fileExtensionForUri(input.sourceFileName) : null) ??
    (input.sourceUri ? fileExtensionForUri(input.sourceUri) : '.txt');
  const fileName =
    input.kind === 'audio'
      ? `original${sourceExtension}`
      : input.kind === 'photo'
        ? `original${sourceExtension === '.m4a' || sourceExtension === '.txt' ? '.jpg' : sourceExtension}`
        : 'original.txt';
  let originalFile = new File(capsuleDirectory, fileName);

  if (input.sourceText !== undefined) {
    originalFile = writeTextFile(capsuleDirectory, fileName, input.sourceText);
  } else if (input.sourceBytes) {
    originalFile = writeBytesFile(capsuleDirectory, fileName, input.sourceBytes);
  } else if (input.sourceUri) {
    await LegacyFileSystem.copyAsync({
      from: input.sourceUri,
      to: originalFile.uri,
    });
    originalFile = new File(originalFile.uri);
  } else {
    throw new Error('증거 원본 없음');
  }

  if (!originalFile.exists) {
    throw new Error('원본 저장 실패');
  }

  input.onStep('원본 저장 완료');

  const savedAt = new Date().toISOString();
  const originalSha256 = await hashFileSha256(originalFile);
  input.onStep('SHA-256 해시 생성 완료');

  const sealedAt = new Date().toISOString();
  const mimeType = input.mimeType ?? mimeTypeForUri(originalFile.uri);
  const durationMillis = input.durationMillis ?? 0;
  const manifestSeed = {
    evidenceVersion: 1,
    id,
    evidenceNo,
    kind: input.kind,
    fileName,
    mimeType,
    createdAt: input.startedAt,
    endedAt: input.stoppedAt,
    sealedAt,
    durationMillis,
    sizeBytes: originalFile.size,
    originalSha256,
    previousRecordHash: input.previousRecordHash,
    serverTransferred: false,
    transcriptSource: 'none',
    originalEdited: false,
    appName: Application.applicationName ?? 'Roozi Cozy Evidence Seal',
    appVersion: Application.nativeApplicationVersion ?? 'expo-dev',
    appBuild: Application.nativeBuildVersion ?? 'expo-dev',
  };
  const manifestSha256 = await hashStringSha256(JSON.stringify(manifestSeed));
  const recordBase: EvidenceRecord = {
    id,
    evidenceNo,
    kind: input.kind,
    originalUri: originalFile.uri,
    fileName,
    mimeType,
    createdAt: input.startedAt,
    endedAt: input.stoppedAt,
    sealedAt,
    durationMillis,
    sizeBytes: originalFile.size,
    originalSha256,
    manifestSha256,
    previousRecordHash: input.previousRecordHash,
    status: 'sealed',
    category: '미분류',
    serverTransferred: false,
    transcriptSource: 'none',
    memo: input.initialMemo,
  };

  writeTextFile(capsuleDirectory, 'manifest.json', JSON.stringify(createManifest(recordBase), null, 2));
  writeTextFile(capsuleDirectory, 'original.sha256', `${originalSha256}  ${fileName}\n`);
  writeTextFile(capsuleDirectory, 'user-note.txt', input.initialMemo ?? '');

  const eventStarted = await createEvidenceEvent({
    recordId: id,
    type: recordEventTypeForKind(input.kind),
    at: input.startedAt,
    payload: { evidenceNo, kind: input.kind, sourceFileName: input.sourceFileName },
  });
  const eventSaved = await createEvidenceEvent({
    recordId: id,
    type: 'ORIGINAL_SAVED',
    at: savedAt,
    payload: { fileName, sizeBytes: originalFile.size },
    previousEventHash: eventStarted.eventHash,
  });
  const eventHash = await createEvidenceEvent({
    recordId: id,
    type: 'HASH_CREATED',
    at: new Date().toISOString(),
    payload: { originalSha256 },
    previousEventHash: eventSaved.eventHash,
  });
  const eventSealed = await createEvidenceEvent({
    recordId: id,
    type: 'SEALED',
    at: sealedAt,
    payload: { manifestSha256, serverTransferred: false, transcriptSource: 'none' },
    previousEventHash: eventHash.eventHash,
  });
  const eventPackage = await createEvidenceEvent({
    recordId: id,
    type: 'PACKAGE_CREATED',
    at: new Date().toISOString(),
    payload: { packageFileName: `${evidenceNo}-package.zip` },
    previousEventHash: eventSealed.eventHash,
  });
  const eventsText = [eventStarted, eventSaved, eventHash, eventSealed, eventPackage]
    .map((event) => JSON.stringify(event))
    .join('\n');

  writeTextFile(capsuleDirectory, 'events.jsonl', `${eventsText}\n`);
  input.onStep('보관 이력 기록 완료');

  const packageInfo = await writeReportAndPackage({
    ...recordBase,
    status: 'export_ready',
    lastEventHash: eventPackage.eventHash,
  });
  input.onStep('제출 패키지 준비 완료');

  return {
    ...recordBase,
    ...packageInfo,
    status: 'export_ready',
    lastEventHash: eventPackage.eventHash,
  } satisfies EvidenceRecord;
}

export default function App() {
  const recorder = useAudioRecorder(voiceRecordingOptions);
  const recorderState = useAudioRecorderState(recorder, 250);
  const [screen, setScreen] = useState<Screen>('home');
  const [records, setRecords] = useState<EvidenceRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState<CaptureMode>('audio');
  const [kindFilter, setKindFilter] = useState<KindFilter>('전체');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('전체');
  const [query, setQuery] = useState('');
  const [oneTapState, setOneTapState] = useState<OneTapState>('ready');
  const [recordingStartedAt, setRecordingStartedAt] = useState<string | null>(null);
  const [sealSteps, setSealSteps] = useState<string[]>([]);
  const [memoDraft, setMemoDraft] = useState('');
  const [quickMemo, setQuickMemo] = useState('');
  const [isMemoModalVisible, setIsMemoModalVisible] = useState(false);
  const [isLoginModalVisible, setIsLoginModalVisible] = useState(false);
  const [loginDraft, setLoginDraft] = useState('');
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [message, setMessage] = useState('대기 중');
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [playbackRecordId, setPlaybackRecordId] = useState<string | null>(null);
  const [subjectRosterText, setSubjectRosterText] = useState('');
  const [calendarMonthKey, setCalendarMonthKey] = useState(() => monthKeyFor(new Date()));
  const [calendarDateFilter, setCalendarDateFilter] = useState<string | null>(null);
  const [lawyerChatDraft, setLawyerChatDraft] = useState('');
  const [lawyerMessages, setLawyerMessages] = useState<LawyerChatMessage[]>(() => [
    {
      id: 'advisor-welcome',
      role: 'advisor',
      text: '전서현 변호사 자문 연결 화면입니다. 상담할 기록의 주체와 상황을 간단히 남겨 주세요.',
      at: new Date().toISOString(),
    },
  ]);

  const selectedRecord = useMemo(
    () => records.find((record) => record.id === selectedId) ?? records[0] ?? null,
    [records, selectedId]
  );
  const player = useAudioPlayer(undefined, { updateInterval: 250 });
  const playerStatus = useAudioPlayerStatus(player);
  const isRecording = recorderState.isRecording;
  const subjectRoster = useMemo(
    () => parseSubjectRoster(subjectRosterText),
    [subjectRosterText]
  );

  const stats = useMemo(
    () => ({
      total: records.length,
      audio: records.filter((record) => record.kind === 'audio').length,
      photo: records.filter((record) => record.kind === 'photo').length,
      memo: records.filter((record) => record.kind === 'memo').length,
      sealed: records.filter((record) => record.status !== 'delete_requested').length,
      packageReady: records.filter((record) => record.packageUri).length,
      discardRequested: records.filter((record) => record.status === 'delete_requested').length,
      storage: records.reduce((sum, record) => sum + record.sizeBytes, 0),
    }),
    [records]
  );
  const subjectGroups = useMemo(() => {
    const groups = new Map<string, EvidenceRecord[]>();

    records.forEach((record) => {
      subjectNamesFor(record).forEach((subject) => {
        const currentRecords = groups.get(subject) ?? [];
        currentRecords.push(record);
        groups.set(subject, currentRecords);
      });
    });

    return Array.from(groups.entries())
      .map(([subject, subjectRecords]) => {
        const sortedSubjectRecords = sortRecords(subjectRecords);

        return {
          subject,
          records: sortedSubjectRecords,
          count: sortedSubjectRecords.length,
          latestAt: sortedSubjectRecords[0]?.createdAt,
          storage: sortedSubjectRecords.reduce((sum, record) => sum + record.sizeBytes, 0),
          audio: sortedSubjectRecords.filter((record) => record.kind === 'audio').length,
          photo: sortedSubjectRecords.filter((record) => record.kind === 'photo').length,
          memo: sortedSubjectRecords.filter((record) => record.kind === 'memo').length,
        };
      })
      .sort(
        (a, b) =>
          b.count - a.count ||
          new Date(b.latestAt ?? 0).getTime() - new Date(a.latestAt ?? 0).getTime() ||
          a.subject.localeCompare(b.subject)
      );
  }, [records]);
  const calendarCountsByDate = useMemo(
    () =>
      records.reduce<Record<string, number>>((counts, record) => {
        const key = dateKeyFor(record.createdAt);
        counts[key] = (counts[key] ?? 0) + 1;
        return counts;
      }, {}),
    [records]
  );
  const calendarDays = useMemo(
    () => buildCalendarDays(calendarMonthKey, calendarCountsByDate),
    [calendarCountsByDate, calendarMonthKey]
  );
  const calendarMonthRecordCount = useMemo(
    () => records.filter((record) => monthKeyFor(record.createdAt) === calendarMonthKey).length,
    [calendarMonthKey, records]
  );
  const selectedCalendarCount = calendarDateFilter
    ? calendarCountsByDate[calendarDateFilter] ?? 0
    : null;
  const filteredRecords = useMemo(() => {
    return records.filter((record) => {
      if (calendarDateFilter) {
        return dateKeyFor(record.createdAt) === calendarDateFilter;
      }

      return monthKeyFor(record.createdAt) === calendarMonthKey;
    });
  }, [calendarDateFilter, calendarMonthKey, records]);
  const archiveVisibleRecords = calendarDateFilter ? filteredRecords : [];
  const archiveListTitle = calendarDateFilter
    ? `${Number(calendarDateFilter.slice(8, 10))}일 기록`
    : '날짜를 선택하세요';
  const durationLabel = useMemo(
    () => formatDuration(recorderState.durationMillis),
    [recorderState.durationMillis]
  );
  const playbackPositionLabel = formatDuration(playerStatus.currentTime * 1000);
  const playbackDurationLabel = selectedRecord?.kind === 'audio'
    ? formatDuration(
        Math.max(selectedRecord.durationMillis, Math.round(playerStatus.duration * 1000))
      )
    : '00:00';
  const playbackProgress =
    selectedRecord?.kind === 'audio' && selectedRecord.durationMillis > 0
      ? Math.min(
          100,
          Math.max(0, (playerStatus.currentTime * 100000) / selectedRecord.durationMillis)
        )
      : 0;

  useEffect(() => {
    async function boot() {
      const [storedRecords, storedSettings] = await Promise.all([
        readRecordIndex(),
        readAppSettings(),
      ]);
      setRecords(storedRecords);
      setSelectedId(storedRecords[0]?.id ?? null);
      setSubjectRosterText(storedSettings.subjectRoster.join('\n'));
    }

    boot().catch(() => {
      setMessage('초기화 실패');
    });
  }, []);

  useEffect(() => {
    setMemoDraft(selectedRecord?.memo ?? '');
  }, [selectedRecord?.id]);

  useEffect(() => {
    if (!message.endsWith('완료')) {
      return undefined;
    }

    setSaveFeedback(message);
    const timer = setTimeout(() => setSaveFeedback(null), 1200);

    return () => clearTimeout(timer);
  }, [message]);

  const persistRecords = async (nextRecords: EvidenceRecord[]) => {
    const sortedRecords = sortRecords(nextRecords);
    setRecords(sortedRecords);
    setSelectedId((currentId) => {
      if (currentId && sortedRecords.some((record) => record.id === currentId)) {
        return currentId;
      }

      return sortedRecords[0]?.id ?? null;
    });
    await writeRecordIndex(sortedRecords);
  };

  const startEvidenceRecording = async () => {
    const { granted } = await requestRecordingPermissionsAsync();

    if (!granted) {
      Alert.alert('마이크 권한', '설정에서 마이크 접근을 허용해 주세요.');
      setMessage('마이크 권한 필요');
      setOneTapState('ready');
      return;
    }

    await setAudioModeAsync({
      allowsRecording: true,
      playsInSilentMode: true,
    });
    player.pause();
    await recorder.prepareToRecordAsync();
    const startedAt = new Date().toISOString();
    recorder.record();
    setRecordingStartedAt(startedAt);
    setSealSteps([]);
    setMessage('녹음 중');
    setOneTapState('recording');
  };

  const stopAndSealRecording = async () => {
    const stoppedAt = new Date().toISOString();
    const durationMillis = recorderState.durationMillis;
    const startedAt =
      recordingStartedAt ?? new Date(Date.now() - durationMillis).toISOString();

    setOneTapState('sealing');
    setSealSteps([]);
    setMessage('원본 봉인 중');

    await recorder.stop();

    if (!recorder.uri) {
      throw new Error('녹음 파일 없음');
    }

    const record = await createEvidenceCapsule({
      kind: 'audio',
      sourceUri: recorder.uri,
      durationMillis,
      startedAt,
      stoppedAt,
      previousRecordHash: records[0]?.manifestSha256,
      onStep: (step) => setSealSteps((current) => [...current, step]),
    });
    const nextRecords = sortRecords([record, ...records]);

    setRecords(nextRecords);
    setSelectedId(record.id);
    setRecordingStartedAt(null);
    await writeRecordIndex(nextRecords);
    setMessage('증거 봉인 완료');
    setOneTapState('sealed');
  };

  const sealPhotoEvidence = async () => {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();

    if (!granted) {
      Alert.alert('카메라 권한', '사진 증거 기록을 위해 카메라 접근을 허용해 주세요.');
      setMessage('카메라 권한 필요');
      return;
    }

    const capturedAt = new Date().toISOString();
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      base64: true,
      quality: 1,
    });

    if (result.canceled || !result.assets?.[0]) {
      setMessage('사진 촬영 취소');
      return;
    }

    const asset = result.assets[0];
    setOneTapState('sealing');
    setSealSteps([]);
    setMessage('사진 원본 봉인 중');

    const record = await createEvidenceCapsule({
      kind: 'photo',
      sourceUri: asset.uri,
      sourceBytes: asset.base64 ? toByteArray(asset.base64) : undefined,
      sourceFileName: asset.fileName ?? undefined,
      mimeType: asset.mimeType ?? mimeTypeForUri(asset.uri),
      startedAt: capturedAt,
      stoppedAt: new Date().toISOString(),
      previousRecordHash: records[0]?.manifestSha256,
      initialMemo: '사진 기록',
      onStep: (step) => setSealSteps((current) => [...current, step]),
    });
    const nextRecords = sortRecords([record, ...records]);

    setRecords(nextRecords);
    setSelectedId(record.id);
    await writeRecordIndex(nextRecords);
    setMessage('사진 증거 봉인 완료');
    setOneTapState('sealed');
  };

  const sealMemoEvidence = async () => {
    const memoText = quickMemo.trim();

    if (!memoText) {
      Alert.alert('메모 입력', '봉인할 메모를 먼저 적어 주세요.');
      setMessage('메모 입력 필요');
      return;
    }

    const startedAt = new Date().toISOString();
    setOneTapState('sealing');
    setSealSteps([]);
    setMessage('메모 원본 봉인 중');

    const record = await createEvidenceCapsule({
      kind: 'memo',
      sourceText: memoText,
      sourceFileName: 'original.txt',
      mimeType: 'text/plain',
      startedAt,
      stoppedAt: new Date().toISOString(),
      previousRecordHash: records[0]?.manifestSha256,
      initialMemo: memoText,
      onStep: (step) => setSealSteps((current) => [...current, step]),
    });
    const nextRecords = sortRecords([record, ...records]);

    setRecords(nextRecords);
    setSelectedId(record.id);
    setQuickMemo('');
    await writeRecordIndex(nextRecords);
    setMessage('메모 증거 봉인 완료');
    setOneTapState('sealed');
  };

  const openLatestEvidence = () => {
    setScreen('archive');
    setOneTapState('ready');
    setMessage('대기 중');
  };

  const resetCompletedCapture = () => {
    if (oneTapState !== 'sealed') {
      return;
    }

    setOneTapState('ready');
    setSealSteps([]);
    setMessage('대기 중');
  };

  const selectCaptureMode = (mode: CaptureMode) => {
    if (oneTapState === 'recording' || oneTapState === 'sealing') {
      return;
    }

    setCaptureMode(mode);
    setIsMemoModalVisible(false);
    resetCompletedCapture();
  };

  const navigateToScreen = (nextScreen: Screen) => {
    setScreen(nextScreen);
    setIsMemoModalVisible(false);
    resetCompletedCapture();
  };

  const openLawyerChat = () => {
    setScreen('lawyerChat');
    setIsMemoModalVisible(false);
    resetCompletedCapture();
    setMessage('자문 채팅 연결');
  };

  const openMemoModal = () => {
    setQuickMemo('');
    setMessage('메모 입력');
    setIsMemoModalVisible(true);
  };

  const closeMemoModal = () => {
    if (isWorking) {
      return;
    }

    setIsMemoModalVisible(false);
  };

  const openLoginModal = () => {
    setLoginDraft(authEmail ?? '');
    setIsLoginModalVisible(true);
  };

  const closeLoginModal = () => {
    setIsLoginModalVisible(false);
  };

  const signIn = () => {
    const nextEmail = loginDraft.trim();

    if (!nextEmail) {
      Alert.alert('로그인', '이메일을 입력해 주세요.');
      return;
    }

    setAuthEmail(nextEmail);
    setIsLoginModalVisible(false);
    setMessage('로그인 완료');
  };

  const signOut = () => {
    setAuthEmail(null);
    setLoginDraft('');
    setMessage('로그아웃 완료');
  };

  const saveMemoFromModal = async () => {
    if (isWorking) {
      return;
    }

    if (!quickMemo.trim()) {
      Alert.alert('메모 입력', '봉인할 메모를 적어 주세요.');
      setMessage('메모 입력 필요');
      return;
    }

    try {
      setIsWorking(true);
      setIsMemoModalVisible(false);
      await sealMemoEvidence();
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
      console.warn('Memo evidence capture failed', error);
      Alert.alert('저장 실패', errorMessage);
      setMessage('저장 실패');
      setSealSteps([]);
      setOneTapState('ready');
    } finally {
      setIsWorking(false);
    }
  };

  const runCaptureAction = async (mode: CaptureMode) => {
    if (isWorking || oneTapState === 'sealing') {
      return;
    }

    try {
      setIsWorking(true);
      setCaptureMode(mode);

      if (oneTapState === 'ready' || oneTapState === 'sealed') {
        if (mode === 'photo') {
          await sealPhotoEvidence();
          return;
        }

        if (mode === 'memo') {
          openMemoModal();
          return;
        }

        await startEvidenceRecording();
        return;
      }

      if (oneTapState === 'recording') {
        if (mode === 'audio') {
          await stopAndSealRecording();
        }

        return;
      }

    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
      console.warn('Evidence capture failed', error);
      Alert.alert('저장 실패', errorMessage);
      setMessage('저장 실패');
      setSealSteps([]);
      setOneTapState('ready');
    } finally {
      setIsWorking(false);
    }
  };

  const oneTapAction = async () => {
    await runCaptureAction(captureMode);
  };

  const oneTapLabel =
    oneTapState === 'recording'
      ? '종료하고 증거 봉인'
      : oneTapState === 'sealing'
        ? '원본 봉인 중...'
        : captureMode === 'photo'
          ? '사진 찍고 증거 봉인'
          : captureMode === 'memo'
            ? '메모 증거 봉인'
            : '민원 방어 기록 시작';

  const togglePlayback = async (record?: EvidenceRecord) => {
    const targetRecord = record ?? selectedRecord;

    if (!targetRecord) {
      return;
    }

    if (targetRecord.kind !== 'audio') {
      setSelectedId(targetRecord.id);
      setMessage('원본 미리보기');
      return;
    }

    if (isRecording) {
      Alert.alert('재생 불가', '녹음 중에는 원본 재생을 멈춰 주세요.');
      return;
    }

    if (targetRecord.id !== selectedRecord?.id) {
      setSelectedId(targetRecord.id);
    }

    try {
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      });

      if (playerStatus.playing && playbackRecordId === targetRecord.id) {
        player.pause();
        setMessage('재생 일시정지');
        return;
      }

      const originalFile = new File(targetRecord.originalUri);

      if (!originalFile.exists) {
        Alert.alert('원본 없음', '기기에 저장된 원본 파일을 찾을 수 없습니다.');
        setMessage('원본 없음');
        return;
      }

      if (playbackRecordId !== targetRecord.id) {
        player.replace({ uri: targetRecord.originalUri });
        setPlaybackRecordId(targetRecord.id);
      }

      if (
        playerStatus.didJustFinish ||
        playerStatus.currentTime * 1000 >= targetRecord.durationMillis - 250
      ) {
        await player.seekTo(0);
      }

      player.play();
      setMessage('원본 재생 중');
    } catch {
      setMessage('재생 실패');
    }
  };

  const saveMemo = async (record: EvidenceRecord) => {
    setIsWorking(true);

    try {
      const event = await appendEvidenceEvent(
        record,
        'MEMO_UPDATED',
        { memoLength: memoDraft.length },
        'device-user'
      );
      const directory = getCapsuleDirectory(record.evidenceNo);
      const updatedRecord = {
        ...record,
        memo: memoDraft,
        lastEventHash: event.eventHash,
      };

      writeTextFile(directory, 'user-note.txt', memoDraft);
      const packageInfo = await writeReportAndPackage(updatedRecord);
      const nextRecord = {
        ...updatedRecord,
        ...packageInfo,
      };
      await persistRecords(records.map((item) => (item.id === record.id ? nextRecord : item)));
      setMessage('메모 저장 완료');
    } catch {
      setMessage('메모 저장 실패');
    } finally {
      setIsWorking(false);
    }
  };

  const saveSubjectRoster = async () => {
    const nextRoster = parseSubjectRoster(subjectRosterText);

    setIsWorking(true);

    try {
      setSubjectRosterText(nextRoster.join('\n'));
      await writeAppSettings({ subjectRoster: nextRoster });
      setMessage('학생명부 저장 완료');
    } catch {
      setMessage('학생명부 저장 실패');
    } finally {
      setIsWorking(false);
    }
  };

  const updateRecordTags = async (
    record: EvidenceRecord,
    nextTags: Pick<EvidenceRecord, 'subjectName' | 'subjectNames' | 'situationTags'>
  ) => {
    setIsWorking(true);

    try {
      const nextSubjectNames = nextTags.subjectNames
        ? uniqueTextItems(nextTags.subjectNames)
        : uniqueTextItems([nextTags.subjectName, ...subjectNamesFor(record)]);
      const updatedRecord = {
        ...record,
        subjectName: nextSubjectNames[0],
        subjectNames: nextSubjectNames,
        situationTags: nextTags.situationTags ?? record.situationTags ?? [],
        taggedAt: new Date().toISOString(),
      };
      const event = await appendEvidenceEvent(
        record,
        'TAGS_UPDATED',
        createTagsPayload(updatedRecord),
        'device-user'
      );
      const taggedRecord = {
        ...updatedRecord,
        lastEventHash: event.eventHash,
      };
      const directory = getCapsuleDirectory(record.evidenceNo);

      writeTextFile(directory, 'tags.json', JSON.stringify(createTagsPayload(taggedRecord), null, 2));
      const packageInfo = await writeReportAndPackage(taggedRecord);

      await persistRecords(
        records.map((item) =>
          item.id === record.id ? { ...taggedRecord, ...packageInfo } : item
        )
      );
      setMessage('태그 저장 완료');
    } catch {
      setMessage('태그 저장 실패');
    } finally {
      setIsWorking(false);
    }
  };

  const toggleSituationTag = (record: EvidenceRecord, tag: string) => {
    if (subjectNamesFor(record).length === 0) {
      Alert.alert('주체 선택', '상황 태그를 달기 전에 주체를 먼저 선택해 주세요.');
      return;
    }

    const currentTags = record.situationTags ?? [];
    const nextTags = currentTags.includes(tag)
      ? currentTags.filter((item) => item !== tag)
      : [...currentTags, tag];

    void updateRecordTags(record, { situationTags: nextTags });
  };

  const createSubjectPackage = async (subject: string, subjectRecords: EvidenceRecord[]) => {
    setIsWorking(true);

    try {
      const rootDirectory = await ensureRecordingStorage();
      const reportsDirectory = new Directory(rootDirectory, 'subject-reports');

      if (!reportsDirectory.exists) {
        reportsDirectory.create({ idempotent: true, intermediates: true });
      }

      const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
      const reportFile = writeTextFile(
        reportsDirectory,
        `${safeReportName(subject)}-${stamp}-report.txt`,
        createSubjectReportText(subject, subjectRecords)
      );
      const sentAt = new Date().toISOString();
      const reportMessage = {
        id: `lawyer-report-${stamp}`,
        role: 'user' as const,
        text: createSubjectChatSummary(subject, subjectRecords),
        at: sentAt,
        attachments: createLawyerAttachments(subject, reportFile, subjectRecords),
        attachmentName: `${subject} 보고서.txt`,
        attachmentUri: reportFile.uri,
        attachmentMeta: `${subjectRecords.length}개 기록 · ${formatFileSize(
          subjectRecords.reduce((sum, record) => sum + record.sizeBytes, 0)
        )}`,
      };
      const advisorMessage = {
        id: `lawyer-report-reply-${stamp}`,
        role: 'advisor' as const,
        text: '채팅에 증거 목록과 태그, 메모 내용을 펼쳐두었습니다. 보고서와 녹음·사진·메모 원본도 함께 연결되어 있습니다.',
        at: new Date().toISOString(),
      };

      setLawyerMessages((current) => [...current, reportMessage, advisorMessage]);
      setScreen('lawyerChat');
      setMessage('자문 변호사 연결 완료');
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : '보고서를 연결할 수 없습니다.';
      console.warn('Subject report creation failed', error);
      Alert.alert('자문 연결 실패', errorMessage);
      setMessage('자문 연결 실패');
    } finally {
      setIsWorking(false);
    }
  };

  const sendLawyerChatMessage = () => {
    const text = lawyerChatDraft.trim();

    if (!text) {
      return;
    }

    const sentAt = new Date().toISOString();
    const userMessage = {
      id: `user-${sentAt}-${lawyerMessages.length}`,
      role: 'user' as const,
      text,
      at: sentAt,
    };
    const advisorMessage = {
      id: `advisor-${sentAt}-${lawyerMessages.length}`,
      role: 'advisor' as const,
      text: '상담 요청 내용을 정리했습니다. 패키징 화면에서 주체별 보고서를 만든 뒤 함께 전달하면 검토가 빨라집니다.',
      at: new Date().toISOString(),
    };

    setLawyerMessages((current) => [...current, userMessage, advisorMessage]);
    setLawyerChatDraft('');
    setMessage('상담 메시지 전송 완료');
  };

  const deleteRecord = (record: EvidenceRecord) => {
    Alert.alert(
      '기록 삭제',
      '이 기록과 저장된 원본 파일을 삭제합니다. 삭제 후에는 되돌릴 수 없습니다.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: async () => {
            setIsWorking(true);

            try {
              if (selectedRecord?.id === record.id) {
                player.pause();
              }

              const directory = getCapsuleDirectory(record.evidenceNo);

              if (directory.exists) {
                directory.delete();
              }

              await persistRecords(records.filter((item) => item.id !== record.id));
              setMessage('기록 삭제 완료');
            } catch {
              setMessage('기록 삭제 실패');
            } finally {
              setIsWorking(false);
            }
          },
        },
      ]
    );
  };

  const sharePackage = async (record: EvidenceRecord) => {
    setIsWorking(true);

    try {
      let workingRecord = record;

      if (!workingRecord.packageUri) {
        const packageInfo = await writeReportAndPackage(workingRecord);
        workingRecord = {
          ...workingRecord,
          ...packageInfo,
          status: 'export_ready',
        };
      }

      const packageFile = new File(workingRecord.packageUri!);

      if (!packageFile.exists) {
        const packageInfo = await writeReportAndPackage(workingRecord);
        workingRecord = {
          ...workingRecord,
          ...packageInfo,
        };
      }

      const available = await Sharing.isAvailableAsync();

      if (!available) {
        Alert.alert('공유 불가', '이 기기에서는 공유 기능을 사용할 수 없습니다.');
        return;
      }

      await Sharing.shareAsync(workingRecord.packageUri!, {
        mimeType: 'application/zip',
        UTI: 'com.pkware.zip-archive',
        dialogTitle: '루지코지 증거 패키지 공유',
      });

      const event = await appendEvidenceEvent(
        workingRecord,
        'EXPORTED',
        { packageFileName: `${workingRecord.evidenceNo}-package.zip` },
        'device-user'
      );
      const updatedRecord = {
        ...workingRecord,
        status: 'exported' as EvidenceStatus,
        exportedAt: new Date().toISOString(),
        lastEventHash: event.eventHash,
      };
      const packageInfo = await writeReportAndPackage(updatedRecord);

      await persistRecords(
        records.map((item) =>
          item.id === record.id ? { ...updatedRecord, ...packageInfo } : item
        )
      );
      setMessage('패키지 공유 완료');
    } catch {
      setMessage('공유 실패');
    } finally {
      setIsWorking(false);
    }
  };

  const markSubmitted = (record: EvidenceRecord) => {
    Alert.alert(
      '기관 제출 표시',
      '사용자가 직접 제출한 뒤에만 제출 표시를 남겨 주세요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '제출 표시',
          onPress: async () => {
            setIsWorking(true);

            try {
              const event = await appendEvidenceEvent(
                record,
                'SUBMITTED',
                { submissionId: `SUB-${record.evidenceNo.replace('RV-', '')}` },
                'device-user'
              );
              const updatedRecord = {
                ...record,
                status: 'submitted' as EvidenceStatus,
                submittedAt: new Date().toISOString(),
                submissionId: `SUB-${record.evidenceNo.replace('RV-', '')}`,
                lastEventHash: event.eventHash,
              };
              const packageInfo = await writeReportAndPackage(updatedRecord);

              await persistRecords(
                records.map((item) =>
                  item.id === record.id ? { ...updatedRecord, ...packageInfo } : item
                )
              );
              setMessage('제출 표시 완료');
            } catch {
              setMessage('제출 표시 실패');
            } finally {
              setIsWorking(false);
            }
          },
        },
      ]
    );
  };

  const requestDiscard = (record: EvidenceRecord) => {
    Alert.alert(
      '폐기 요청',
      '원본은 즉시 삭제되지 않고 폐기 요청 이력이 남습니다.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '폐기 요청',
          style: 'destructive',
          onPress: async () => {
            setIsWorking(true);

            try {
              const event = await appendEvidenceEvent(
                record,
                'DELETE_REQUESTED',
                { retained: true },
                'device-user'
              );
              const updatedRecord = {
                ...record,
                status: 'delete_requested' as EvidenceStatus,
                discardRequestedAt: new Date().toISOString(),
                lastEventHash: event.eventHash,
              };
              const packageInfo = await writeReportAndPackage(updatedRecord);

              await persistRecords(
                records.map((item) =>
                  item.id === record.id ? { ...updatedRecord, ...packageInfo } : item
                )
              );
              setMessage('폐기 요청 기록 완료');
            } catch {
              setMessage('폐기 요청 실패');
            } finally {
              setIsWorking(false);
            }
          },
        },
      ]
    );
  };

  const categoryFilters: CategoryFilter[] = [
    '전체',
    '민원',
    '학부모',
    '교권보호',
    '폭언',
    '협박',
    '반복민원',
    '업무방해',
    '미분류',
  ];
  const kindFilters: KindFilter[] = ['전체', 'audio', 'photo', 'memo'];
  const activeMode = modePresentation[captureMode];
  const isCaptureLocked = oneTapState === 'recording' || oneTapState === 'sealing';
  const oneTapIcon = activeMode.label;
  const oneTapSubText =
    oneTapState === 'recording'
      ? '녹음 시간이 증거 카드에 함께 기록됩니다'
      : oneTapState === 'sealed' && selectedRecord
        ? `${selectedRecord.evidenceNo} 봉인 완료`
        : activeMode.detail;
  const actionStateLabel =
    oneTapState === 'recording'
      ? '녹음 중'
      : oneTapState === 'sealing'
        ? '봉인 중'
        : oneTapState === 'sealed'
          ? '봉인 완료'
          : message;
  const moveCalendarMonth = (amount: number) => {
    setCalendarMonthKey((current) => shiftMonthKey(current, amount));
    setCalendarDateFilter(null);
  };
  const captureOrbLabel = (mode: CaptureMode) => {
    if (oneTapState === 'recording' && mode === 'audio') {
      return durationLabel;
    }

    if (oneTapState === 'sealing' && mode === captureMode) {
      return '저장 중';
    }

    if (oneTapState === 'sealed' && mode === captureMode) {
      return '완료';
    }

    return modePresentation[mode].label;
  };
  const captureOrbCaption = (mode: CaptureMode) => {
    if (oneTapState === 'recording' && mode === 'audio') {
      return '다시 눌러 종료';
    }

    if (oneTapState === 'sealed' && mode === captureMode && selectedRecord) {
      return selectedRecord.evidenceNo;
    }

    if (mode === 'audio') {
      return '기본 수집';
    }

    return '누르면 수집';
  };
  const isCaptureOrbDisabled = (mode: CaptureMode) =>
    oneTapState === 'sealing' ||
    isWorking ||
    (oneTapState === 'recording' && mode !== 'audio');

  return (
    <SafeAreaView style={styles.screen}>
      <ExpoStatusBar
        backgroundColor={tokens.colors.background}
        style="dark"
        translucent={false}
      />
      <View style={styles.appShell}>
        {screen === 'home' ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.homeScreen}
          >
            <View style={styles.homeHeader}>
              <View style={styles.homeBrandLockup}>
                <Image source={logoSource} style={styles.headerLogo} resizeMode="cover" />
                <Text style={styles.headerBrandText}>루지코지</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={authEmail ? signOut : openLoginModal}
                style={({ pressed }) => [
                  styles.authHeaderButton,
                  authEmail ? styles.authHeaderButtonActive : null,
                  pressed ? styles.subtlePressed : null,
                ]}
              >
                <Text
                  style={[
                    styles.authHeaderButtonText,
                    authEmail ? styles.authHeaderButtonTextActive : null,
                  ]}
                >
                  {authEmail ? '로그아웃' : '로그인'}
                </Text>
              </Pressable>
            </View>

            <View style={styles.captureTriangleStage}>
              <CaptureOrb
                active={captureMode === 'audio'}
                caption={captureOrbCaption('audio')}
                disabled={isCaptureOrbDisabled('audio')}
                isRecording={oneTapState === 'recording'}
                label={captureOrbLabel('audio')}
                mode="audio"
                onPress={() => runCaptureAction('audio')}
                size="small"
                busy={oneTapState === 'sealing' && captureMode === 'audio'}
              />

              <View style={styles.captureTriangleBase}>
                <CaptureOrb
                  active={captureMode === 'photo'}
                  caption={captureOrbCaption('photo')}
                  disabled={isCaptureOrbDisabled('photo')}
                  isRecording={false}
                  label={captureOrbLabel('photo')}
                  mode="photo"
                  onPress={() => runCaptureAction('photo')}
                  size="small"
                  busy={oneTapState === 'sealing' && captureMode === 'photo'}
                />
                <CaptureOrb
                  active={captureMode === 'memo'}
                  caption={captureOrbCaption('memo')}
                  disabled={isCaptureOrbDisabled('memo')}
                  isRecording={false}
                  label={captureOrbLabel('memo')}
                  mode="memo"
                  onPress={() => runCaptureAction('memo')}
                  size="small"
                  busy={oneTapState === 'sealing' && captureMode === 'memo'}
                />
              </View>

              <Text style={styles.captureTriangleHint}>
                {oneTapState === 'recording'
                  ? '중앙 버튼을 다시 누르면 봉인됩니다'
                  : oneTapState === 'sealed' && selectedRecord
                    ? `${selectedRecord.evidenceNo} 저장 완료`
                    : '원하는 증거 버튼을 바로 누르세요'}
              </Text>
            </View>

          </ScrollView>
        ) : null}

        {screen === 'archive' ? (
          <View style={styles.archiveScreen}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.archiveContent}
            >
              <View style={styles.archiveTopBar}>
                <Text style={styles.screenTitle}>보관함</Text>
                <Text style={styles.archiveTopCount}>{stats.total}개</Text>
              </View>

              <View style={styles.archiveSummaryCard}>
                <View style={styles.calendarHeader}>
                  <View>
                    <Text style={styles.archiveSummaryLabel}>캘린더</Text>
                    <Text style={styles.calendarMonthText}>
                      {formatMonthKey(calendarMonthKey)} · {calendarMonthRecordCount}개
                    </Text>
                  </View>
                  <View style={styles.calendarNav}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => moveCalendarMonth(-1)}
                      style={({ pressed }) => [
                        styles.calendarNavButton,
                        pressed ? styles.subtlePressed : null,
                      ]}
                    >
                      <Text style={styles.calendarNavText}>‹</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => moveCalendarMonth(1)}
                      style={({ pressed }) => [
                        styles.calendarNavButton,
                        pressed ? styles.subtlePressed : null,
                      ]}
                    >
                      <Text style={styles.calendarNavText}>›</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.calendarWeekRow}>
                  {['일', '월', '화', '수', '목', '금', '토'].map((weekday) => (
                    <Text key={weekday} style={styles.calendarWeekday}>
                      {weekday}
                    </Text>
                  ))}
                </View>

                <View style={styles.calendarGrid}>
                  {calendarDays.map((day) => {
                    const isSelected = day.key === calendarDateFilter;
                    const hasRecords = day.count > 0;

                    return (
                      <Pressable
                        key={day.key}
                        accessibilityRole="button"
                        disabled={!day.inMonth}
                        onPress={() =>
                          setCalendarDateFilter((current) =>
                            current === day.key ? null : day.key
                          )
                        }
                        style={({ pressed }) => [
                          styles.calendarDay,
                          !day.inMonth ? styles.calendarDayMuted : null,
                          hasRecords ? styles.calendarDayHasRecords : null,
                          isSelected ? styles.calendarDaySelected : null,
                          pressed ? styles.subtlePressed : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.calendarDayText,
                            !day.inMonth ? styles.calendarDayTextMuted : null,
                            isSelected ? styles.calendarDayTextSelected : null,
                          ]}
                        >
                          {day.inMonth ? day.day : ''}
                        </Text>
                        {hasRecords ? (
                          day.count > 1 ? (
                            <Text
                              style={[
                                styles.calendarMiniCount,
                                isSelected ? styles.calendarMiniCountSelected : null,
                              ]}
                            >
                              {day.count}
                            </Text>
                          ) : (
                            <View
                              style={[
                                styles.calendarRecordDot,
                                isSelected ? styles.calendarRecordDotSelected : null,
                              ]}
                            />
                          )
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>

                {calendarDateFilter ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setCalendarDateFilter(null)}
                    style={({ pressed }) => [
                      styles.calendarSelectionBar,
                      pressed ? styles.subtlePressed : null,
                    ]}
                  >
                    <Text style={styles.calendarSelectionText}>
                      {Number(calendarDateFilter.slice(8, 10))}일 기록 {selectedCalendarCount}개
                    </Text>
                    <Text style={styles.calendarSelectionClear}>전체 보기</Text>
                  </Pressable>
                ) : (
                  <Text style={styles.calendarHintText}>
                    날짜를 누르면 기록이 아래에 정리됩니다.
                  </Text>
                )}
              </View>

              <View style={styles.archiveSectionHeader}>
                <Text style={styles.archiveSectionTitle}>{archiveListTitle}</Text>
                <Text style={styles.archiveSectionCount}>
                  {calendarDateFilter ? `${archiveVisibleRecords.length}개` : ''}
                </Text>
              </View>

              <View style={styles.archiveList}>
                {archiveVisibleRecords.length === 0 ? (
                  <View style={styles.archiveQuietHint}>
                    <Text style={styles.archiveQuietTitle}>
                      {calendarDateFilter ? '이 날은 기록이 없어요' : '날짜를 눌러 기록을 확인하세요'}
                    </Text>
                    <Text style={styles.archiveQuietBody}>
                      {calendarDateFilter
                        ? '다른 날짜를 선택하거나 홈에서 새 기록을 남겨 보세요.'
                        : '기록이 있는 날짜에는 작은 표시가 남습니다.'}
                    </Text>
                  </View>
                ) : (
                  archiveVisibleRecords.map((record) => {
                    const isSelected = selectedRecord?.id === record.id;
                    const activeSubjects = subjectNamesFor(record);

                    return (
                      <Pressable
                        key={record.id}
                        accessibilityRole="button"
                        onPress={() => setSelectedId(record.id)}
                        style={({ pressed }) => [
                          styles.archiveCard,
                          isSelected ? styles.archiveCardSelected : null,
                          pressed ? styles.subtlePressed : null,
                        ]}
                      >
                        <View style={styles.archiveRecordRow}>
                          <View
                            style={[
                              styles.archiveKindDot,
                              record.kind === 'audio' ? styles.archiveKindDotAudio : null,
                              record.kind === 'photo' ? styles.archiveKindDotPhoto : null,
                              record.kind === 'memo' ? styles.archiveKindDotMemo : null,
                            ]}
                          />
                          <View style={styles.archiveRecordBody}>
                            <View style={styles.archiveRecordTop}>
                              <Text style={styles.cardTitle} numberOfLines={1}>
                                {formatTime(record.createdAt).slice(0, 5)} · {recordKindLabel(record.kind)}
                              </Text>
                              <Text style={styles.recordTimeText}>{isSelected ? '열림' : '보기'}</Text>
                            </View>
                            <Text style={styles.cardSubtitle} numberOfLines={1}>
                              {activeSubjects.join(', ') || record.evidenceNo}
                              {record.situationTags?.length
                                ? ` · ${record.situationTags.slice(0, 2).join(', ')}`
                                : ''}
                            </Text>
                          </View>
                        </View>

                        {isSelected ? (
                          <View style={styles.selectedTools}>
                            {record.kind === 'audio' ? (
                              <View style={styles.inlinePlayer}>
                                <Pressable
                                  accessibilityRole="button"
                                  onPress={() => togglePlayback(record)}
                                  style={({ pressed }) => [
                                    styles.playCircle,
                                    pressed ? styles.subtlePressed : null,
                                  ]}
                                >
                                  <Text style={styles.playSymbol}>
                                    {isSelected && playerStatus.playing ? 'II' : 'PLAY'}
                                  </Text>
                                </Pressable>
                                <View style={styles.playerBody}>
                                  <View style={styles.cardProgressTrack}>
                                    <View
                                      style={[
                                        styles.cardProgressFill,
                                        { width: isSelected ? `${playbackProgress}%` : '0%' },
                                      ]}
                                    />
                                  </View>
                                  <Text style={styles.cardDuration}>
                                    {isSelected
                                      ? `${playbackPositionLabel} / ${playbackDurationLabel}`
                                      : formatDuration(record.durationMillis)}
                                  </Text>
                                </View>
                              </View>
                            ) : null}

                            {record.kind === 'photo' ? (
                              <Image
                                source={{ uri: record.originalUri }}
                                style={styles.photoPreview}
                                resizeMode="cover"
                              />
                            ) : null}

                            {record.kind === 'memo' ? (
                              <View style={styles.memoPreviewBox}>
                                <Text style={styles.memoPreviewText} numberOfLines={4}>
                                  {record.memo}
                                </Text>
                              </View>
                            ) : null}

                            <View style={styles.tagPanel}>
                              <View style={styles.tagPanelHeader}>
                                <Text style={styles.tagPanelTitle}>태깅</Text>
                                <Text style={styles.tagPanelCaption}>복수 선택 가능</Text>
                              </View>

                              <Text style={styles.tagLabel}>주체</Text>
                              {subjectRoster.length > 0 ? (
                                <ScrollView
                                  horizontal
                                  showsHorizontalScrollIndicator={false}
                                  contentContainerStyle={styles.tagChipRow}
                                >
                                  {subjectRoster.map((subject) => {
                                    const isActive = activeSubjects.includes(subject);

                                    return (
                                      <Pressable
                                        key={subject}
                                        accessibilityRole="button"
                                        disabled={isWorking}
                                        onPress={() => {
                                          const nextSubjects = isActive
                                            ? activeSubjects.filter((item) => item !== subject)
                                            : [...activeSubjects, subject];

                                          void updateRecordTags(record, {
                                            subjectNames: nextSubjects,
                                          });
                                        }}
                                        style={({ pressed }) => [
                                          styles.subjectChip,
                                          isActive ? styles.subjectChipActive : null,
                                          isWorking ? styles.disabledControl : null,
                                          pressed ? styles.subtlePressed : null,
                                        ]}
                                      >
                                        <Text
                                          style={[
                                            styles.subjectChipText,
                                            isActive ? styles.subjectChipTextActive : null,
                                          ]}
                                        >
                                          {subject}
                                        </Text>
                                      </Pressable>
                                    );
                                  })}
                                </ScrollView>
                              ) : (
                                <Pressable
                                  accessibilityRole="button"
                                  onPress={() => navigateToScreen('settings')}
                                  style={({ pressed }) => [
                                    styles.emptyRosterButton,
                                    pressed ? styles.subtlePressed : null,
                                  ]}
                                >
                                  <Text style={styles.emptyRosterText}>설정에서 학생명부 입력</Text>
                                </Pressable>
                              )}

                              <Text style={styles.tagLabel}>상황</Text>
                              <View style={styles.situationGrid}>
                                {situationTagOptions.map((tag) => {
                                  const isActive = record.situationTags?.includes(tag) ?? false;

                                  return (
                                    <Pressable
                                      key={tag}
                                      accessibilityRole="button"
                                      disabled={isWorking || activeSubjects.length === 0}
                                      onPress={() => toggleSituationTag(record, tag)}
                                      style={({ pressed }) => [
                                        styles.situationChip,
                                        isActive ? styles.situationChipActive : null,
                                        activeSubjects.length === 0
                                          ? styles.situationChipDisabled
                                          : null,
                                        isWorking ? styles.disabledControl : null,
                                        pressed ? styles.subtlePressed : null,
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          styles.situationChipText,
                                          isActive ? styles.situationChipTextActive : null,
                                        ]}
                                      >
                                        {tag}
                                      </Text>
                                    </Pressable>
                                  );
                                })}
                              </View>
                            </View>

                            <View style={styles.memoEditCard}>
                              <Text style={styles.inputLabel}>사용자 메모</Text>
                              <TextInput
                                value={memoDraft}
                                onChangeText={setMemoDraft}
                                placeholder="예) 고성, 반복 요구, 업무 외 요구가 있었다고 기록"
                                placeholderTextColor={tokens.colors.textTertiary}
                                multiline
                                style={styles.memoInput}
                              />
                            </View>
                            <View style={styles.cardActions}>
                              <ActionButton
                                label="메모 저장"
                                variant="secondary"
                                disabled={isWorking}
                                onPress={() => saveMemo(record)}
                              />
                              <ActionButton
                                label="삭제"
                                variant="danger"
                                disabled={isWorking}
                                onPress={() => deleteRecord(record)}
                              />
                            </View>
                          </View>
                        ) : null}
                      </Pressable>
                    );
                  })
                )}
              </View>
            </ScrollView>
          </View>
        ) : null}

        {screen === 'package' ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.packageScreen}
          >
            <View style={styles.packageHeader}>
              <View>
                <Text style={styles.screenTitle}>패키징</Text>
                <Text style={styles.screenSummary}>
                  주체별로 기록을 묶어 보고서를 만듭니다
                </Text>
              </View>
              <View style={styles.packageCountPill}>
                <Text style={styles.packageCountText}>{subjectGroups.length}명</Text>
              </View>
            </View>

            <View style={styles.lawyerConnectCard}>
              <View style={styles.lawyerConnectTop}>
                <View style={styles.lawyerConnectMark}>
                  <Text style={styles.lawyerConnectMarkText}>J</Text>
                </View>
                <View style={styles.lawyerConnectTextBlock}>
                  <Text style={styles.lawyerConnectTitle}>전서현 변호사</Text>
                  <Text style={styles.lawyerConnectBody}>
                    학교폭력·형사 전문 자문
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={openLawyerChat}
                  style={({ pressed }) => [
                    styles.lawyerConnectButton,
                    pressed ? styles.actionPressed : null,
                  ]}
                >
                  <Text style={styles.lawyerConnectButtonText}>연결</Text>
                </Pressable>
              </View>
              <View style={styles.lawyerProfilePanel}>
                <View style={styles.lawyerProfileChipRow}>
                  <Text style={styles.lawyerProfileChip}>학교폭력 전문</Text>
                  <Text style={styles.lawyerProfileChip}>형사 전문</Text>
                  <Text style={styles.lawyerProfileChip}>교권보호 조력</Text>
                </View>
                <Text style={styles.lawyerProfileLine}>
                  대한변호사협회 등록 학교폭력·형사 전문변호사
                </Text>
                <Text style={styles.lawyerProfileLine}>
                  교육청 학교폭력대책심의위원회 위원
                </Text>
                <Text style={styles.lawyerProfileLine}>
                  대법원 국선변호인 · 국가인권위원회 전문상담위원
                </Text>
                <Text style={styles.lawyerProfileLine}>
                  한양대 정책학과 · 서울시립대 법학전문대학원 석사
                </Text>
                <Text style={styles.lawyerProfileLine}>
                  학교폭력 사건 및 교권보호위원회 피해교사 조력 다수
                </Text>
              </View>
            </View>

            <View style={styles.packageList}>
              {subjectGroups.length === 0 ? (
                <EmptyState
                  title="묶을 주체가 없어요"
                  body="보관함에서 기록을 누르고 주체 태그를 먼저 달아 주세요."
                />
              ) : (
                subjectGroups.map((group) => (
                  <View key={group.subject} style={styles.packageCard}>
                    <View style={styles.packageCardTop}>
                      <View style={styles.packageSubjectBlock}>
                        <Text style={styles.packageSubjectName} numberOfLines={1}>
                          {group.subject}
                        </Text>
                        <Text style={styles.packageSubjectMeta}>
                          {group.count}개 · {formatFileSize(group.storage)}
                          {group.latestAt ? ` · 최근 ${formatShortDate(group.latestAt)}` : ''}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        disabled={isWorking}
                        onPress={() => createSubjectPackage(group.subject, group.records)}
                        style={({ pressed }) => [
                          styles.packageReportButton,
                          isWorking ? styles.disabledControl : null,
                          pressed ? styles.actionPressed : null,
                        ]}
                      >
                        <Text style={styles.packageReportButtonText}>변호사 전달</Text>
                      </Pressable>
                    </View>

                    <View style={styles.packageTypeRow}>
                      <Text style={styles.packageTypePill}>녹음 {group.audio}</Text>
                      <Text style={styles.packageTypePill}>사진 {group.photo}</Text>
                      <Text style={styles.packageTypePill}>메모 {group.memo}</Text>
                    </View>

                    <View style={styles.packageRecordPreview}>
                      {group.records.slice(0, 3).map((record) => (
                        <View key={record.id} style={styles.packageRecordLine}>
                          <RecordKindMark kind={record.kind} />
                          <Text style={styles.packageRecordText} numberOfLines={1}>
                            {formatShortDate(record.createdAt)} · {recordKindLabel(record.kind)} ·{' '}
                            {record.situationTags?.length
                              ? record.situationTags.slice(0, 2).join(', ')
                              : '상황 미지정'}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ))
              )}
            </View>
          </ScrollView>
        ) : null}

        {screen === 'lawyerChat' ? (
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.chatScreen}
          >
            <View style={styles.chatHeader}>
              <Pressable
                accessibilityRole="button"
                onPress={() => navigateToScreen('package')}
                style={({ pressed }) => [
                  styles.chatBackButton,
                  pressed ? styles.subtlePressed : null,
                ]}
              >
                <Text style={styles.chatBackText}>‹</Text>
              </Pressable>
              <View style={styles.chatHeaderTextBlock}>
                <Text style={styles.chatTitle}>전서현 변호사</Text>
                <Text style={styles.chatSubtitle}>학교폭력·형사 전문 자문</Text>
              </View>
              <View style={styles.chatStatusPill}>
                <Text style={styles.chatStatusText}>연결</Text>
              </View>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.chatMessageList}
            >
              {lawyerMessages.map((chatMessage) => {
                const isUser = chatMessage.role === 'user';
                const chatAttachments =
                  chatMessage.attachments ??
                  (chatMessage.attachmentName && chatMessage.attachmentUri
                    ? [
                        {
                          kind: 'report' as const,
                          name: chatMessage.attachmentName,
                          uri: chatMessage.attachmentUri,
                          meta: chatMessage.attachmentMeta ?? '자문 검토용 보고서',
                        },
                      ]
                    : []);

                return (
                  <View
                    key={chatMessage.id}
                    style={[
                      styles.chatBubbleRow,
                      isUser ? styles.chatBubbleRowUser : null,
                    ]}
                  >
                    <View
                      style={[
                        styles.chatBubble,
                        isUser ? styles.chatBubbleUser : styles.chatBubbleAdvisor,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chatBubbleText,
                          isUser ? styles.chatBubbleTextUser : null,
                        ]}
                      >
                        {chatMessage.text}
                      </Text>
                      {chatAttachments.length > 0 ? (
                        <View style={styles.chatAttachmentStack}>
                          {chatAttachments.map((attachment) => (
                            <View
                              key={`${attachment.kind}-${attachment.uri}`}
                              style={[
                                styles.chatAttachment,
                                isUser ? styles.chatAttachmentUser : null,
                              ]}
                            >
                              {attachment.kind === 'photo' ? (
                                <Image
                                  source={{ uri: attachment.uri }}
                                  style={styles.chatAttachmentPreview}
                                  resizeMode="cover"
                                />
                              ) : (
                                <View
                                  style={[
                                    styles.chatAttachmentIcon,
                                    isUser ? styles.chatAttachmentIconUser : null,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.chatAttachmentIconText,
                                      isUser ? styles.chatAttachmentIconTextUser : null,
                                    ]}
                                  >
                                    {attachmentIconLabel(attachment.kind)}
                                  </Text>
                                </View>
                              )}
                              <View style={styles.chatAttachmentTextBlock}>
                                <Text
                                  style={[
                                    styles.chatAttachmentName,
                                    isUser ? styles.chatAttachmentNameUser : null,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {attachment.name}
                                </Text>
                                <Text
                                  style={[
                                    styles.chatAttachmentMeta,
                                    isUser ? styles.chatAttachmentMetaUser : null,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {attachment.meta}
                                </Text>
                              </View>
                            </View>
                          ))}
                        </View>
                      ) : null}
                      <Text
                        style={[
                          styles.chatBubbleTime,
                          isUser ? styles.chatBubbleTimeUser : null,
                        ]}
                      >
                        {formatTime(chatMessage.at).slice(0, 5)}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>

            <View style={styles.chatComposer}>
              <TextInput
                value={lawyerChatDraft}
                onChangeText={setLawyerChatDraft}
                placeholder="상담할 내용을 적어 주세요"
                placeholderTextColor={tokens.colors.textTertiary}
                multiline
                style={styles.chatInput}
              />
              <Pressable
                accessibilityRole="button"
                disabled={!lawyerChatDraft.trim()}
                onPress={sendLawyerChatMessage}
                style={({ pressed }) => [
                  styles.chatSendButton,
                  !lawyerChatDraft.trim() ? styles.chatSendButtonDisabled : null,
                  pressed ? styles.actionPressed : null,
                ]}
              >
                <Text style={styles.chatSendButtonText}>전송</Text>
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        ) : null}

        {screen === 'settings' ? (
          <ScrollView contentContainerStyle={styles.settingsScreen}>
            <View style={styles.screenHeader}>
              <Text style={styles.screenTitle}>설정</Text>
              <Text style={styles.screenSummary}>명부, 안내, 보관 현황</Text>
            </View>

            <SectionTitle title="학생명부" caption="한 줄에 한 명씩 입력하면 보관함에서 바로 태깅할 수 있어요" />
            <View style={styles.rosterCard}>
              <TextInput
                value={subjectRosterText}
                onChangeText={setSubjectRosterText}
                placeholder={'홍길동\n김민준\n이서연'}
                placeholderTextColor={tokens.colors.textTertiary}
                multiline
                textAlignVertical="top"
                style={styles.rosterInput}
              />
              <Pressable
                accessibilityRole="button"
                disabled={isWorking}
                onPress={saveSubjectRoster}
                style={({ pressed }) => [
                  styles.rosterSaveButton,
                  isWorking ? styles.disabledControl : null,
                  pressed ? styles.actionPressed : null,
                ]}
              >
                <Text style={styles.rosterSaveText}>명부 저장</Text>
              </Pressable>
            </View>

            <SectionTitle title="법적 안내" caption="업무상 방어 기록에 맞게 사용하세요" />
            <View style={styles.legalBox}>
              <Text style={styles.legalText}>
                본 앱은 본인이 참여한 업무상 민원 응대 기록의 보존을 돕기 위한 도구입니다.
                본인이 참여하지 않은 타인 간 대화의 녹음은 법적 문제가 될 수 있습니다.
                기관 내부 규정과 개인정보 처리 기준을 확인하세요.
              </Text>
            </View>

            <SectionTitle title="보관 현황" caption={`${formatFileSize(stats.storage)} 사용 중`} />
            <View style={styles.settingsStatGrid}>
              <StatCard label="전체" value={`${stats.total}개`} />
              <StatCard label="녹음" value={`${stats.audio}개`} tone="audio" />
              <StatCard label="사진" value={`${stats.photo}개`} tone="photo" />
              <StatCard label="메모" value={`${stats.memo}개`} tone="memo" />
              <StatCard label="패키지" value={`${stats.packageReady}개`} tone="success" />
            </View>
          </ScrollView>
        ) : null}

        <Modal
          animationType="fade"
          transparent
          visible={isMemoModalVisible}
          onRequestClose={closeMemoModal}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.memoModalRoot}
          >
            <View style={styles.memoModalBackdrop} />
            <View style={styles.memoModalCard}>
              <View style={styles.memoModalHeader}>
                <View>
                  <Text style={styles.memoModalTitle}>메모 봉인</Text>
                  <Text style={styles.memoModalSubtitle}>내용을 적고 바로 저장해요.</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  disabled={isWorking}
                  onPress={closeMemoModal}
                  style={({ pressed }) => [
                    styles.memoModalClose,
                    isWorking ? styles.disabledControl : null,
                    pressed ? styles.subtlePressed : null,
                  ]}
                >
                  <Text style={styles.memoModalCloseText}>닫기</Text>
                </Pressable>
              </View>

              <TextInput
                value={quickMemo}
                onChangeText={setQuickMemo}
                placeholder="지금 남길 내용을 적어 주세요"
                placeholderTextColor={tokens.colors.textTertiary}
                multiline
                autoFocus
                textAlignVertical="top"
                style={styles.memoModalInput}
              />

              <View style={styles.memoModalActions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={isWorking}
                  onPress={closeMemoModal}
                  style={({ pressed }) => [
                    styles.memoModalButton,
                    styles.memoModalButtonSecondary,
                    isWorking ? styles.disabledControl : null,
                    pressed ? styles.subtlePressed : null,
                  ]}
                >
                  <Text style={styles.memoModalButtonTextSecondary}>취소</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={isWorking || !quickMemo.trim()}
                  onPress={saveMemoFromModal}
                  style={({ pressed }) => [
                    styles.memoModalButton,
                    styles.memoModalButtonPrimary,
                    isWorking || !quickMemo.trim() ? styles.memoModalButtonDisabled : null,
                    pressed ? styles.actionPressed : null,
                  ]}
                >
                  {isWorking ? (
                    <ActivityIndicator color={tokens.colors.surface} />
                  ) : (
                    <Text style={styles.memoModalButtonTextPrimary}>저장하고 봉인</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        <Modal
          animationType="fade"
          transparent
          visible={isLoginModalVisible}
          onRequestClose={closeLoginModal}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.authModalRoot}
          >
            <View style={styles.memoModalBackdrop} />
            <View style={styles.authModalCard}>
              <Text style={styles.authModalTitle}>로그인</Text>
              <Text style={styles.authModalSubtitle}>
                서버 연동 전까지는 기기 안에서만 로그인 상태를 유지합니다.
              </Text>
              <TextInput
                value={loginDraft}
                onChangeText={setLoginDraft}
                placeholder="email@example.com"
                placeholderTextColor={tokens.colors.textTertiary}
                autoCapitalize="none"
                keyboardType="email-address"
                style={styles.authModalInput}
              />
              <View style={styles.authModalActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={closeLoginModal}
                  style={({ pressed }) => [
                    styles.authModalButton,
                    styles.authModalButtonSecondary,
                    pressed ? styles.subtlePressed : null,
                  ]}
                >
                  <Text style={styles.authModalButtonTextSecondary}>취소</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={!loginDraft.trim()}
                  onPress={signIn}
                  style={({ pressed }) => [
                    styles.authModalButton,
                    styles.authModalButtonPrimary,
                    !loginDraft.trim() ? styles.memoModalButtonDisabled : null,
                    pressed ? styles.actionPressed : null,
                  ]}
                >
                  <Text style={styles.authModalButtonTextPrimary}>로그인</Text>
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {saveFeedback ? (
          <View pointerEvents="none" style={styles.saveFeedback}>
            <View style={styles.saveFeedbackIcon}>
              <Text style={styles.saveFeedbackCheck}>✓</Text>
            </View>
            <Text style={styles.saveFeedbackText}>{saveFeedback}</Text>
          </View>
        ) : null}

        {screen !== 'lawyerChat' ? (
          <View style={styles.bottomNav}>
            <NavButton active={screen === 'home'} label="홈" onPress={() => navigateToScreen('home')} />
            <NavButton active={screen === 'archive'} label="보관함" onPress={() => navigateToScreen('archive')} />
            <NavButton active={screen === 'package'} label="패키징" onPress={() => navigateToScreen('package')} />
            <NavButton active={screen === 'settings'} label="설정" onPress={() => navigateToScreen('settings')} />
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

function TrustPill({ label }: { label: string }) {
  return (
    <View style={styles.trustPill}>
      <View style={styles.trustDot} />
      <Text style={styles.trustPillText}>{label}</Text>
    </View>
  );
}

function StatusBadge({
  label,
  tone = 'primary',
}: {
  label: string;
  tone?: 'primary' | 'success' | 'danger' | 'neutral';
}) {
  return (
    <View
      style={[
        styles.statusBadge,
        tone === 'success' ? styles.statusBadgeSuccess : null,
        tone === 'danger' ? styles.statusBadgeDanger : null,
        tone === 'neutral' ? styles.statusBadgeNeutral : null,
      ]}
    >
      <Text
        style={[
          styles.statusBadgeText,
          tone === 'success' ? styles.statusBadgeTextSuccess : null,
          tone === 'danger' ? styles.statusBadgeTextDanger : null,
          tone === 'neutral' ? styles.statusBadgeTextNeutral : null,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

function Badge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: EvidenceKind | 'neutral';
}) {
  return (
    <View
      style={[
        styles.badge,
        tone === 'audio' ? styles.badgeAudio : null,
        tone === 'photo' ? styles.badgePhoto : null,
        tone === 'memo' ? styles.badgeMemo : null,
      ]}
    >
      <Text
        style={[
          styles.badgeText,
          tone !== 'neutral' ? styles.badgeTextStrong : null,
          tone === 'audio' ? styles.badgeTextAudio : null,
          tone === 'photo' ? styles.badgeTextPhoto : null,
          tone === 'memo' ? styles.badgeTextMemo : null,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

function SectionTitle({ title, caption }: { title: string; caption?: string }) {
  return (
    <View style={styles.sectionTitleBlock}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {caption ? <Text style={styles.sectionCaption}>{caption}</Text> : null}
    </View>
  );
}

function ProgressRow({ label }: { label: string }) {
  return (
    <View style={styles.progressRow}>
      <View style={styles.progressCheck}>
        <Text style={styles.progressCheckText}>✓</Text>
      </View>
      <Text style={styles.progressRowText}>{label}</Text>
    </View>
  );
}

function InfoLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoLine}>
      <Text style={styles.infoLineLabel}>{label}</Text>
      <Text style={styles.infoLineValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function StatCard({
  label,
  value,
  tone = 'primary',
}: {
  label: string;
  value: string;
  tone?: 'primary' | 'audio' | 'photo' | 'memo' | 'success' | 'danger';
}) {
  return (
    <View
      style={[
        styles.statCard,
        tone === 'audio' ? styles.statCardAudio : null,
        tone === 'photo' ? styles.statCardPhoto : null,
        tone === 'memo' ? styles.statCardMemo : null,
        tone === 'success' ? styles.statCardSuccess : null,
        tone === 'danger' ? styles.statCardDanger : null,
      ]}
    >
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function ArchiveMetric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.archiveMetric}>
      <Text style={styles.archiveMetricValue}>{value}</Text>
      <Text style={styles.archiveMetricLabel}>{label}</Text>
    </View>
  );
}

function RecordKindMark({ kind }: { kind: EvidenceKind }) {
  return (
    <View
      style={[
        styles.recordKindMark,
        kind === 'audio' ? styles.recordKindMarkAudio : null,
        kind === 'photo' ? styles.recordKindMarkPhoto : null,
        kind === 'memo' ? styles.recordKindMarkMemo : null,
      ]}
    >
      <Text
        style={[
          styles.recordKindMarkText,
          kind === 'audio' ? styles.recordKindMarkTextAudio : null,
          kind === 'photo' ? styles.recordKindMarkTextPhoto : null,
          kind === 'memo' ? styles.recordKindMarkTextMemo : null,
        ]}
      >
        {recordKindLabel(kind).slice(0, 1)}
      </Text>
    </View>
  );
}

function CaptureButtonIcon({
  mode,
  isRecording,
}: {
  mode: CaptureMode;
  isRecording: boolean;
}) {
  if (mode === 'photo') {
    return (
      <View style={styles.cameraIcon}>
        <View style={styles.cameraTopBar} />
        <View style={styles.cameraBody}>
          <View style={styles.cameraFlash} />
          <View style={styles.cameraLens}>
            <View style={styles.cameraLensCore} />
          </View>
        </View>
      </View>
    );
  }

  if (mode === 'memo') {
    return (
      <View style={styles.memoIcon}>
        <View style={styles.memoCorner} />
        <View style={styles.memoLineLong} />
        <View style={styles.memoLineMid} />
        <View style={styles.memoLineShort} />
      </View>
    );
  }

  return (
    <View style={styles.micIcon}>
      <View style={[styles.micHead, isRecording ? styles.micHeadRecording : null]}>
        <View style={styles.micHighlight} />
      </View>
      <View style={styles.micArc} />
      <View style={styles.micStemLine} />
      <View style={styles.micBaseLine} />
    </View>
  );
}

function CaptureOrb({
  active,
  busy,
  caption,
  disabled,
  isRecording,
  label,
  mode,
  onPress,
  size,
}: {
  active: boolean;
  busy?: boolean;
  caption: string;
  disabled?: boolean;
  isRecording: boolean;
  label: string;
  mode: CaptureMode;
  onPress: () => void;
  size: 'large' | 'small';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.captureOrb,
        size === 'large' ? styles.captureOrbLarge : styles.captureOrbSmall,
        active ? styles.captureOrbActive : null,
        size === 'large' && active ? styles.captureOrbLargeActive : null,
        size === 'small' && active ? styles.captureOrbSmallActive : null,
        mode === 'audio' ? styles.captureOrbAudio : null,
        mode === 'photo' ? styles.captureOrbPhoto : null,
        mode === 'memo' ? styles.captureOrbMemo : null,
        isRecording ? styles.captureOrbRecording : null,
        disabled ? styles.captureOrbDisabled : null,
        pressed ? styles.captureOrbPressed : null,
      ]}
    >
      <View
        style={[
          styles.captureOrbGradientRing,
          mode === 'audio' ? styles.captureOrbGradientRingAudio : null,
          mode === 'photo' ? styles.captureOrbGradientRingPhoto : null,
          mode === 'memo' ? styles.captureOrbGradientRingMemo : null,
        ]}
      >
        <View
          style={[
            styles.captureOrbGradientBlob,
            styles.captureOrbGradientBlobTop,
            mode === 'audio' ? styles.captureOrbGradientBlobTopAudio : null,
            mode === 'photo' ? styles.captureOrbGradientBlobTopPhoto : null,
            mode === 'memo' ? styles.captureOrbGradientBlobTopMemo : null,
          ]}
        />
        <View
          style={[
            styles.captureOrbGradientBlob,
            styles.captureOrbGradientBlobRight,
            mode === 'audio' ? styles.captureOrbGradientBlobRightAudio : null,
            mode === 'photo' ? styles.captureOrbGradientBlobRightPhoto : null,
            mode === 'memo' ? styles.captureOrbGradientBlobRightMemo : null,
          ]}
        />
        <View
          style={[
            styles.captureOrbGradientBlob,
            styles.captureOrbGradientBlobLeft,
            mode === 'audio' ? styles.captureOrbGradientBlobLeftAudio : null,
            mode === 'photo' ? styles.captureOrbGradientBlobLeftPhoto : null,
            mode === 'memo' ? styles.captureOrbGradientBlobLeftMemo : null,
          ]}
        />
      </View>
      <View
        style={[
          styles.captureOrbSurface,
          size === 'large' ? styles.captureOrbSurfaceLarge : styles.captureOrbSurfaceSmall,
          active ? styles.captureOrbSurfaceActive : null,
          isRecording ? styles.captureOrbSurfaceRecording : null,
        ]}
      >
        <View
          style={[
            styles.captureOrbIconPlate,
            size === 'large' ? styles.captureOrbIconPlateLarge : null,
            active ? styles.captureOrbIconPlateActive : null,
          ]}
        >
          {busy ? (
            <ActivityIndicator
              color={
                mode === 'memo'
                  ? tokens.colors.memoStrong
                  : mode === 'photo'
                    ? tokens.colors.photo
                    : tokens.colors.audio
              }
            />
          ) : (
            <View style={size === 'small' && !active ? styles.captureOrbIconSmall : null}>
              <CaptureButtonIcon mode={mode} isRecording={isRecording} />
            </View>
          )}
        </View>
        <Text
          style={[
            styles.captureOrbLabel,
            size === 'large' ? styles.captureOrbLabelLarge : null,
            active ? styles.captureOrbLabelActive : null,
            isRecording ? styles.captureOrbLabelRecording : null,
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
        <Text
          style={[
            styles.captureOrbCaption,
            active ? styles.captureOrbCaptionActive : null,
            isRecording ? styles.captureOrbCaptionRecording : null,
          ]}
          numberOfLines={1}
        >
          {caption}
        </Text>
      </View>
    </Pressable>
  );
}

function ActionButton({
  label,
  variant,
  disabled,
  onPress,
}: {
  label: string;
  variant: 'primary' | 'secondary' | 'success' | 'danger';
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        variant === 'primary' ? styles.actionButtonPrimary : null,
        variant === 'secondary' ? styles.actionButtonSecondary : null,
        variant === 'success' ? styles.actionButtonSuccess : null,
        variant === 'danger' ? styles.actionButtonDanger : null,
        disabled ? styles.disabledControl : null,
        pressed ? styles.subtlePressed : null,
      ]}
    >
      <Text
        style={[
          styles.actionButtonText,
          variant === 'danger' ? styles.actionButtonTextDanger : null,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.emptyBox}>
      <View style={styles.emptyMark}>
        <View style={styles.emptyMarkDot} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

function navIconForLabel(label: string) {
  if (label === '홈') {
    return '⌂';
  }

  if (label === '보관함') {
    return '▦';
  }

  if (label === '패키징') {
    return '↗';
  }

  return '⚙';
}

function NavButton({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.navButton,
        active ? styles.navButtonActive : null,
        pressed ? styles.subtlePressed : null,
      ]}
    >
      <Text style={[styles.navIconText, active ? styles.navIconTextActive : null]}>
        {navIconForLabel(label)}
      </Text>
    </Pressable>
  );
}

function PolicyRow({ title, description }: { title: string; description: string }) {
  return (
    <View style={styles.policyRow}>
      <View style={styles.policyIcon}>
        <View style={styles.policyIconCore} />
      </View>
      <View style={styles.policyTextBlock}>
        <Text style={styles.settingTitle}>{title}</Text>
        <Text style={styles.settingDesc}>{description}</Text>
      </View>
      <View style={styles.policyCheck}>
        <Text style={styles.policyCheckText}>ON</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: tokens.colors.background,
  },
  appShell: {
    flex: 1,
    backgroundColor: tokens.colors.background,
    paddingTop: topSystemInset,
  },
  homeScreen: {
    paddingBottom: floatingNavContentInset,
    paddingHorizontal: tokens.spacing[24],
    paddingTop: 10,
  },
  homeHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 40,
  },
  homeBrandLockup: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 9,
  },
  headerLogo: {
    borderColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 12,
    borderWidth: 1,
    height: 34,
    width: 34,
  },
  headerBrandText: {
    color: tokens.colors.textPrimary,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 21,
  },
  authHeaderButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 34,
    paddingHorizontal: 13,
  },
  authHeaderButtonActive: {
    backgroundColor: tokens.colors.ink,
    borderColor: tokens.colors.ink,
  },
  authHeaderButtonText: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  authHeaderButtonTextActive: {
    color: tokens.colors.surface,
  },
  brandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 9,
  },
  brandLogo: {
    borderColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 15,
    borderWidth: 1,
    height: 42,
    width: 42,
  },
  brandName: {
    color: tokens.colors.textPrimary,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 18,
  },
  brandSubName: {
    color: tokens.colors.textTertiary,
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 14,
  },
  heroCopy: {
    marginTop: 38,
  },
  heroTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 27,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 34,
  },
  heroSubtitle: {
    ...tokens.typography.body,
    color: tokens.colors.textSecondary,
    marginTop: 5,
  },
  modeRail: {
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderColor: 'rgba(255, 255, 255, 0.9)',
    borderWidth: 1,
    borderRadius: 999,
    flexDirection: 'row',
    gap: 4,
    marginTop: 36,
    padding: 4,
  },
  modeButton: {
    alignItems: 'center',
    borderRadius: 999,
    flex: 1,
    justifyContent: 'center',
    minHeight: 41,
  },
  modeButtonActive: {
    backgroundColor: tokens.colors.surface,
    shadowColor: tokens.colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.11,
    shadowRadius: 16,
    elevation: 1,
  },
  modeButtonAudio: {
    backgroundColor: tokens.colors.audioSoft,
  },
  modeButtonPhoto: {
    backgroundColor: tokens.colors.photoSoft,
  },
  modeButtonMemo: {
    backgroundColor: tokens.colors.memoSoft,
  },
  modeEyebrow: {
    color: tokens.colors.textTertiary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0,
    lineHeight: 14,
  },
  modeButtonText: {
    color: tokens.colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  modeButtonTextActive: {
    color: tokens.colors.primary,
    fontWeight: '800',
  },
  modeButtonTextAudio: {
    color: tokens.colors.audio,
  },
  modeButtonTextPhoto: {
    color: tokens.colors.photo,
  },
  modeButtonTextMemo: {
    color: tokens.colors.memoStrong,
  },
  captureTriangleStage: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 50,
    minHeight: 410,
  },
  captureTriangleBase: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 14,
    justifyContent: 'center',
    marginTop: 18,
    minHeight: 156,
    width: '100%',
  },
  captureTriangleHint: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
    marginTop: 12,
    textAlign: 'center',
  },
  captureOrb: {
    ...tokens.shadow.floating,
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  captureOrbLarge: {
    borderRadius: 74,
    height: 148,
    width: 148,
  },
  captureOrbSmall: {
    borderRadius: 74,
    height: 148,
    width: 148,
  },
  captureOrbActive: {
    shadowOpacity: 0.12,
    shadowRadius: 22,
    elevation: 5,
  },
  captureOrbLargeActive: {
    borderRadius: 74,
  },
  captureOrbSmallActive: {
    borderRadius: 74,
  },
  captureOrbAudio: {
    backgroundColor: tokens.colors.surface,
    shadowColor: tokens.colors.audio,
  },
  captureOrbPhoto: {
    backgroundColor: tokens.colors.surface,
    shadowColor: tokens.colors.photo,
  },
  captureOrbMemo: {
    backgroundColor: tokens.colors.surface,
    shadowColor: tokens.colors.memoStrong,
  },
  captureOrbRecording: {
    backgroundColor: tokens.colors.surface,
    shadowColor: tokens.colors.audio,
  },
  captureOrbDisabled: {
    opacity: 0.42,
  },
  captureOrbPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.97 }],
  },
  captureOrbGradientRing: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.72,
  },
  captureOrbGradientRingAudio: {
    backgroundColor: '#F6DDE6',
  },
  captureOrbGradientRingPhoto: {
    backgroundColor: '#E3DEF8',
  },
  captureOrbGradientRingMemo: {
    backgroundColor: '#DDF0F6',
  },
  captureOrbGradientBlob: {
    borderRadius: 999,
    position: 'absolute',
  },
  captureOrbGradientBlobTop: {
    height: '54%',
    left: '13%',
    top: '-22%',
    width: '74%',
  },
  captureOrbGradientBlobTopAudio: {
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
  },
  captureOrbGradientBlobTopPhoto: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
  },
  captureOrbGradientBlobTopMemo: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
  },
  captureOrbGradientBlobRight: {
    height: '68%',
    right: '-18%',
    top: '11%',
    width: '68%',
  },
  captureOrbGradientBlobRightAudio: {
    backgroundColor: 'rgba(238, 173, 154, 0.32)',
  },
  captureOrbGradientBlobRightPhoto: {
    backgroundColor: 'rgba(126, 151, 232, 0.3)',
  },
  captureOrbGradientBlobRightMemo: {
    backgroundColor: 'rgba(118, 208, 230, 0.34)',
  },
  captureOrbGradientBlobLeft: {
    bottom: '-18%',
    height: '70%',
    left: '-18%',
    width: '70%',
  },
  captureOrbGradientBlobLeftAudio: {
    backgroundColor: 'rgba(222, 111, 145, 0.34)',
  },
  captureOrbGradientBlobLeftPhoto: {
    backgroundColor: 'rgba(141, 123, 234, 0.34)',
  },
  captureOrbGradientBlobLeftMemo: {
    backgroundColor: 'rgba(108, 199, 230, 0.28)',
  },
  captureOrbSurface: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderColor: 'rgba(255, 255, 255, 0.92)',
    borderWidth: 1,
    justifyContent: 'center',
    position: 'absolute',
  },
  captureOrbSurfaceLarge: {
    borderRadius: 69,
    bottom: 5,
    left: 5,
    right: 5,
    top: 5,
  },
  captureOrbSurfaceSmall: {
    borderRadius: 69,
    bottom: 5,
    left: 5,
    right: 5,
    top: 5,
  },
  captureOrbSurfaceActive: {
    backgroundColor: '#FFFFFF',
  },
  captureOrbSurfaceRecording: {
    backgroundColor: '#FFF8FB',
  },
  captureOrbBloom: {
    borderRadius: 999,
    height: 74,
    opacity: 0.08,
    position: 'absolute',
    right: 14,
    top: 13,
    transform: [{ rotate: '20deg' }],
    width: 112,
  },
  captureOrbBloomAudio: {
    backgroundColor: tokens.colors.audio,
  },
  captureOrbBloomPhoto: {
    backgroundColor: tokens.colors.photo,
  },
  captureOrbBloomMemo: {
    backgroundColor: tokens.colors.memo,
  },
  captureOrbIconPlate: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderColor: 'rgba(255, 255, 255, 0.74)',
    borderRadius: 34,
    borderWidth: 1,
    height: 68,
    justifyContent: 'center',
    width: 68,
  },
  captureOrbIconPlateLarge: {
    borderRadius: 45,
    height: 90,
    width: 90,
  },
  captureOrbIconPlateActive: {
    backgroundColor: tokens.colors.surface,
  },
  captureOrbIconSmall: {
    transform: [{ scale: 0.94 }],
  },
  captureOrbLabel: {
    color: tokens.colors.textPrimary,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 19,
    marginTop: 7,
    maxWidth: '84%',
    textAlign: 'center',
  },
  captureOrbLabelLarge: {
    fontSize: 15,
    lineHeight: 20,
    marginTop: 7,
  },
  captureOrbLabelActive: {
    color: tokens.colors.textPrimary,
  },
  captureOrbLabelRecording: {
    color: tokens.colors.audio,
  },
  captureOrbCaption: {
    color: tokens.colors.textTertiary,
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 14,
    marginTop: 1,
    maxWidth: '80%',
    textAlign: 'center',
  },
  captureOrbCaptionActive: {
    color: tokens.colors.textSecondary,
  },
  captureOrbCaptionRecording: {
    color: tokens.colors.textSecondary,
  },
  quickMemoCard: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 18,
    borderWidth: 1,
    gap: tokens.spacing[8],
    marginTop: tokens.spacing[16],
    padding: tokens.spacing[16],
  },
  inputLabel: {
    color: tokens.colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  quickMemoInput: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 14,
    color: tokens.colors.textPrimary,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 22,
    minHeight: 94,
    padding: 14,
    textAlignVertical: 'top',
  },
  memoModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: tokens.spacing[20],
  },
  memoModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(117, 103, 232, 0.18)',
  },
  memoModalCard: {
    ...tokens.shadow.floating,
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.memoBorder,
    borderRadius: 28,
    borderWidth: 1,
    gap: tokens.spacing[16],
    padding: tokens.spacing[20],
  },
  memoModalHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: tokens.spacing[12],
    justifyContent: 'space-between',
  },
  memoModalTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 19,
    fontWeight: '800',
    lineHeight: 26,
  },
  memoModalSubtitle: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 2,
  },
  memoModalClose: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 34,
    paddingHorizontal: 13,
  },
  memoModalCloseText: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  memoModalInput: {
    backgroundColor: tokens.colors.memoSoft,
    borderColor: tokens.colors.memoBorder,
    borderRadius: 20,
    borderWidth: 1,
    color: tokens.colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 23,
    minHeight: 174,
    padding: 16,
  },
  memoModalActions: {
    flexDirection: 'row',
    gap: tokens.spacing[8],
  },
  memoModalButton: {
    alignItems: 'center',
    borderRadius: 18,
    flex: 1,
    justifyContent: 'center',
    minHeight: 52,
    paddingHorizontal: tokens.spacing[12],
  },
  memoModalButtonSecondary: {
    backgroundColor: tokens.colors.surfaceMuted,
  },
  memoModalButtonPrimary: {
    backgroundColor: tokens.colors.memo,
  },
  memoModalButtonDisabled: {
    opacity: 0.45,
  },
  memoModalButtonTextSecondary: {
    color: tokens.colors.textSecondary,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  memoModalButtonTextPrimary: {
    color: tokens.colors.surface,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  authModalRoot: {
    flex: 1,
    justifyContent: 'center',
    padding: tokens.spacing[24],
  },
  authModalCard: {
    ...tokens.shadow.floating,
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 28,
    borderWidth: 1,
    padding: tokens.spacing[20],
  },
  authModalTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 28,
  },
  authModalSubtitle: {
    color: tokens.colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 20,
    marginTop: 6,
  },
  authModalInput: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderColor: tokens.colors.border,
    borderRadius: 18,
    borderWidth: 1,
    color: tokens.colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 21,
    marginTop: 16,
    minHeight: 52,
    paddingHorizontal: 15,
  },
  authModalActions: {
    flexDirection: 'row',
    gap: tokens.spacing[8],
    marginTop: 14,
  },
  authModalButton: {
    alignItems: 'center',
    borderRadius: 18,
    flex: 1,
    justifyContent: 'center',
    minHeight: 50,
  },
  authModalButtonSecondary: {
    backgroundColor: tokens.colors.surfaceMuted,
  },
  authModalButtonPrimary: {
    backgroundColor: tokens.colors.ink,
  },
  authModalButtonTextSecondary: {
    color: tokens.colors.textSecondary,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  authModalButtonTextPrimary: {
    color: tokens.colors.surface,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  powerStage: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 54,
    minHeight: 300,
  },
  powerHalo: {
    ...tokens.shadow.floating,
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.audio,
    borderRadius: 122,
    borderWidth: 8,
    height: 244,
    justifyContent: 'center',
    shadowColor: tokens.colors.audio,
    shadowOpacity: 0.18,
    width: 244,
  },
  powerHaloAudio: {
    backgroundColor: '#FFF8FB',
    borderColor: tokens.colors.audio,
    shadowColor: tokens.colors.audio,
  },
  powerHaloPhoto: {
    backgroundColor: '#FBF8FF',
    borderColor: tokens.colors.photo,
    shadowColor: tokens.colors.photo,
  },
  powerHaloMemo: {
    backgroundColor: '#F7FCFF',
    borderColor: tokens.colors.memo,
    shadowColor: tokens.colors.memo,
  },
  powerHaloRecording: {
    backgroundColor: '#FFF6FA',
    borderColor: tokens.colors.audio,
    shadowColor: tokens.colors.audio,
  },
  powerHaloAccent: {
    backgroundColor: tokens.colors.accentPink,
    borderRadius: 999,
    height: 76,
    opacity: 0.16,
    position: 'absolute',
    right: 20,
    top: 18,
    transform: [{ rotate: '22deg' }],
    width: 132,
  },
  powerHaloAccentPhoto: {
    backgroundColor: tokens.colors.photo,
  },
  powerHaloAccentMemo: {
    backgroundColor: tokens.colors.memo,
  },
  powerHaloAccentRecording: {
    backgroundColor: tokens.colors.audio,
    opacity: 0.2,
  },
  powerButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderColor: 'rgba(255, 255, 255, 0.98)',
    borderRadius: 88,
    borderWidth: 8,
    height: 176,
    justifyContent: 'center',
    shadowColor: tokens.colors.shadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.12,
    shadowRadius: 22,
    width: 176,
    elevation: 5,
  },
  powerButtonAudio: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.audioSoft,
    shadowColor: tokens.colors.audio,
  },
  powerButtonPhoto: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.photoSoft,
    shadowColor: tokens.colors.photo,
  },
  powerButtonMemo: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.memoSoft,
    shadowColor: tokens.colors.memoStrong,
  },
  powerButtonRecording: {
    backgroundColor: tokens.colors.danger,
    borderColor: tokens.colors.dangerSoft,
    shadowColor: tokens.colors.danger,
  },
  powerButtonDisabled: {
    opacity: 0.68,
  },
  powerButtonInner: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
    borderColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 68,
    borderWidth: 2,
    height: 136,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 136,
  },
  powerButtonShine: {
    backgroundColor: 'rgba(255, 255, 255, 0.76)',
    borderRadius: 999,
    height: 34,
    position: 'absolute',
    top: 14,
    width: 88,
  },
  powerButtonIconPlate: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 46,
    borderWidth: 1,
    height: 92,
    justifyContent: 'center',
    width: 92,
  },
  micIcon: {
    alignItems: 'center',
    height: 68,
    justifyContent: 'center',
    width: 68,
  },
  micHead: {
    alignItems: 'center',
    backgroundColor: tokens.colors.audio,
    borderRadius: 16,
    height: 38,
    justifyContent: 'flex-start',
    overflow: 'hidden',
    paddingTop: 7,
    width: 28,
  },
  micHeadRecording: {
    backgroundColor: tokens.colors.audio,
  },
  micHighlight: {
    backgroundColor: 'rgba(255, 255, 255, 0.48)',
    borderRadius: 999,
    height: 4,
    width: 12,
  },
  micArc: {
    borderBottomColor: tokens.colors.audio,
    borderBottomWidth: 4,
    borderLeftColor: tokens.colors.audio,
    borderLeftWidth: 4,
    borderRadius: 18,
    borderRightColor: tokens.colors.audio,
    borderRightWidth: 4,
    height: 28,
    position: 'absolute',
    top: 22,
    width: 42,
  },
  micStemLine: {
    backgroundColor: tokens.colors.audio,
    borderRadius: 999,
    height: 14,
    marginTop: 3,
    width: 5,
  },
  micBaseLine: {
    backgroundColor: tokens.colors.audio,
    borderRadius: 999,
    height: 5,
    marginTop: 2,
    width: 30,
  },
  cameraIcon: {
    alignItems: 'center',
    height: 66,
    justifyContent: 'center',
    width: 70,
  },
  cameraTopBar: {
    backgroundColor: tokens.colors.photo,
    borderRadius: 8,
    height: 10,
    position: 'absolute',
    top: 11,
    width: 24,
    zIndex: 2,
  },
  cameraBody: {
    alignItems: 'center',
    backgroundColor: tokens.colors.photo,
    borderRadius: 17,
    height: 44,
    justifyContent: 'center',
    marginTop: 8,
    width: 58,
  },
  cameraFlash: {
    backgroundColor: 'rgba(255, 255, 255, 0.58)',
    borderRadius: 4,
    height: 7,
    position: 'absolute',
    right: 10,
    top: 9,
    width: 7,
  },
  cameraLens: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderRadius: 15,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  cameraLensCore: {
    backgroundColor: tokens.colors.photo,
    borderRadius: 8,
    height: 16,
    width: 16,
  },
  memoIcon: {
    backgroundColor: tokens.colors.memo,
    borderRadius: 14,
    height: 58,
    overflow: 'hidden',
    paddingHorizontal: 12,
    paddingTop: 16,
    width: 48,
  },
  memoCorner: {
    backgroundColor: 'rgba(255, 255, 255, 0.7)',
    borderBottomLeftRadius: 8,
    height: 16,
    position: 'absolute',
    right: 0,
    top: 0,
    width: 16,
  },
  memoLineLong: {
    backgroundColor: tokens.colors.surface,
    borderRadius: 999,
    height: 4,
    marginBottom: 7,
    opacity: 0.95,
    width: 24,
  },
  memoLineMid: {
    backgroundColor: tokens.colors.surface,
    borderRadius: 999,
    height: 4,
    marginBottom: 7,
    opacity: 0.9,
    width: 20,
  },
  memoLineShort: {
    backgroundColor: tokens.colors.surface,
    borderRadius: 999,
    height: 4,
    opacity: 0.85,
    width: 14,
  },
  powerIcon: {
    alignItems: 'center',
    height: 66,
    justifyContent: 'center',
    width: 66,
  },
  powerIconRing: {
    borderColor: tokens.colors.primary,
    borderRadius: 27,
    borderWidth: 6,
    height: 54,
    opacity: 0.96,
    width: 54,
  },
  powerIconRingAudio: {
    borderColor: tokens.colors.audio,
  },
  powerIconRingPhoto: {
    borderColor: tokens.colors.photo,
  },
  powerIconRingMemo: {
    borderColor: tokens.colors.memoStrong,
  },
  powerIconRingRecording: {
    borderColor: tokens.colors.surface,
  },
  powerIconStem: {
    backgroundColor: tokens.colors.primary,
    borderRadius: 4,
    height: 29,
    position: 'absolute',
    top: 0,
    width: 6,
    zIndex: 1,
  },
  powerIconStemAudio: {
    backgroundColor: tokens.colors.audio,
  },
  powerIconStemPhoto: {
    backgroundColor: tokens.colors.photo,
  },
  powerIconStemMemo: {
    backgroundColor: tokens.colors.memoStrong,
  },
  powerIconStemRecording: {
    backgroundColor: tokens.colors.surface,
  },
  powerTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 29,
    marginTop: 22,
    textAlign: 'center',
  },
  powerCaption: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 4,
    textAlign: 'center',
  },
  heroActionCard: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: tokens.spacing[20],
    minHeight: 262,
    overflow: 'hidden',
    padding: tokens.spacing[16],
  },
  heroActionPhoto: {
    backgroundColor: tokens.colors.surface,
  },
  heroActionMemo: {
    backgroundColor: tokens.colors.surface,
  },
  heroActionRecording: {
    backgroundColor: tokens.colors.surface,
  },
  heroActionDisabled: {
    backgroundColor: tokens.colors.surface,
    opacity: 0.82,
  },
  heroActionTop: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heroActionEyebrow: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 17,
  },
  captureSummary: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    marginTop: 22,
  },
  captureSummaryIcon: {
    alignItems: 'center',
    backgroundColor: tokens.colors.primarySoft,
    borderRadius: 18,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  captureSummaryIconText: {
    color: tokens.colors.primary,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  captureSummaryText: {
    flex: 1,
  },
  captureSummaryTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 27,
  },
  captureSummaryDesc: {
    color: tokens.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
    marginTop: 3,
  },
  capturePolicyList: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 8,
    gap: 9,
    marginTop: 18,
    padding: 12,
  },
  heroActionBar: {
    alignItems: 'center',
    backgroundColor: tokens.colors.primary,
    borderRadius: 4,
    justifyContent: 'center',
    marginTop: 18,
    minHeight: 50,
  },
  heroActionBarDanger: {
    backgroundColor: tokens.colors.danger,
  },
  heroActionBarDisabled: {
    opacity: 0.62,
  },
  heroActionBarText: {
    color: tokens.colors.surface,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 21,
  },
  captureResultText: {
    color: tokens.colors.success,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 9,
    textAlign: 'center',
  },
  guideList: {
    borderColor: tokens.colors.border,
    borderRadius: 8,
    borderWidth: 1,
    gap: 10,
    marginTop: tokens.spacing[16],
    padding: 14,
  },
  guideRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  guideDot: {
    backgroundColor: tokens.colors.primary,
    borderRadius: 3,
    height: 6,
    width: 6,
  },
  guideText: {
    color: tokens.colors.textSecondary,
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  actionIconWrap: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: tokens.colors.primarySoft,
    borderRadius: 38,
    height: 76,
    justifyContent: 'center',
    marginTop: 26,
    width: 76,
  },
  actionIconText: {
    color: tokens.colors.primary,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0,
  },
  recordingTimerBlock: {
    alignItems: 'center',
    marginTop: tokens.spacing[24],
  },
  durationLabel: {
    color: tokens.colors.audio,
    fontSize: 56,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 66,
  },
  recordingHint: {
    color: tokens.colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    marginTop: tokens.spacing[8],
  },
  heroActionTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 29,
    marginTop: tokens.spacing[20],
    textAlign: 'center',
  },
  heroActionCaption: {
    color: tokens.colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
    marginTop: 6,
    textAlign: 'center',
  },
  infoCard: {
    backgroundColor: 'transparent',
    borderRadius: 0,
    marginTop: tokens.spacing[16],
    paddingHorizontal: 2,
  },
  infoCardTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 22,
  },
  infoCardBody: {
    ...tokens.typography.body,
    color: tokens.colors.textSecondary,
    marginTop: 6,
  },
  progressCard: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 8,
    borderWidth: 1,
    gap: 10,
    marginTop: tokens.spacing[16],
    padding: tokens.spacing[16],
  },
  progressHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  progressTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 24,
  },
  progressRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  progressCheck: {
    alignItems: 'center',
    backgroundColor: tokens.colors.successSoft,
    borderRadius: 10,
    height: 22,
    justifyContent: 'center',
    width: 22,
  },
  progressCheckText: {
    color: tokens.colors.success,
    fontSize: 12,
    fontWeight: '800',
  },
  progressRowText: {
    color: tokens.colors.textSecondary,
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  },
  sealedFacts: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 6,
    gap: tokens.spacing[8],
    marginTop: tokens.spacing[4],
    padding: tokens.spacing[12],
  },
  trustGrid: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    marginTop: 16,
  },
  trustInlineText: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  trustDivider: {
    backgroundColor: tokens.colors.divider,
    borderRadius: 1,
    height: 3,
    width: 3,
  },
  trustPill: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius[30],
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: tokens.spacing[12],
    paddingVertical: tokens.spacing[8],
  },
  trustDot: {
    backgroundColor: tokens.colors.success,
    borderRadius: 4,
    height: 7,
    width: 7,
  },
  trustPillText: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
  },
  archiveScreen: {
    flex: 1,
    paddingHorizontal: 0,
    paddingTop: 12,
  },
  archiveContent: {
    paddingBottom: floatingNavContentInset,
  },
  archiveTopBar: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
    paddingHorizontal: tokens.spacing[24],
  },
  archiveTopCount: {
    color: tokens.colors.textTertiary,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  screenHeader: {
    gap: tokens.spacing[4],
    marginBottom: tokens.spacing[16],
    paddingHorizontal: tokens.spacing[24],
  },
  screenTitle: {
    ...tokens.typography.heading,
    color: tokens.colors.textPrimary,
  },
  screenSummary: {
    ...tokens.typography.caption,
    color: tokens.colors.textSecondary,
  },
  statGrid: {
    flexDirection: 'row',
    gap: tokens.spacing[8],
    marginBottom: 14,
    paddingHorizontal: tokens.spacing[20],
  },
  archiveSummaryCard: {
    ...tokens.shadow.card,
    backgroundColor: tokens.colors.surface,
    borderColor: 'rgba(117, 103, 232, 0.08)',
    borderRadius: 28,
    borderWidth: 1,
    marginHorizontal: tokens.spacing[20],
    padding: 16,
  },
  archiveSummaryTop: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  archiveSummaryLabel: {
    color: tokens.colors.textTertiary,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 15,
  },
  calendarHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  calendarMonthText: {
    color: tokens.colors.textPrimary,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 27,
    marginTop: 2,
  },
  calendarNav: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
  },
  calendarNavButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 15,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  calendarNavText: {
    color: tokens.colors.textPrimary,
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 22,
  },
  calendarWeekRow: {
    flexDirection: 'row',
    marginTop: 14,
  },
  calendarWeekday: {
    color: tokens.colors.textTertiary,
    flex: 1,
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 14,
    textAlign: 'center',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 6,
  },
  calendarDay: {
    alignItems: 'center',
    borderRadius: 14,
    height: 40,
    justifyContent: 'center',
    marginTop: 3,
    width: `${100 / 7}%`,
  },
  calendarDayMuted: {
    opacity: 0,
  },
  calendarDayHasRecords: {
    backgroundColor: 'transparent',
  },
  calendarDaySelected: {
    backgroundColor: tokens.colors.ink,
  },
  calendarDayText: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 15,
  },
  calendarDayTextMuted: {
    color: tokens.colors.textTertiary,
  },
  calendarDayTextSelected: {
    color: tokens.colors.surface,
  },
  calendarCountBadge: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderRadius: 7,
    height: 14,
    justifyContent: 'center',
    marginTop: 1,
    minWidth: 14,
    paddingHorizontal: 3,
  },
  calendarCountBadgeSelected: {
    backgroundColor: tokens.colors.surface,
  },
  calendarCountText: {
    color: tokens.colors.audio,
    fontSize: 8,
    fontWeight: '800',
    lineHeight: 10,
  },
  calendarCountTextSelected: {
    color: tokens.colors.audio,
  },
  calendarRecordDot: {
    backgroundColor: tokens.colors.audio,
    borderRadius: 3,
    height: 5,
    marginTop: 3,
    width: 5,
  },
  calendarRecordDotSelected: {
    backgroundColor: tokens.colors.surface,
  },
  calendarMiniCount: {
    color: tokens.colors.audio,
    fontSize: 9,
    fontWeight: '800',
    lineHeight: 11,
    marginTop: 1,
  },
  calendarMiniCountSelected: {
    color: tokens.colors.surface,
  },
  calendarSelectionBar: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    minHeight: 40,
    paddingHorizontal: 13,
  },
  calendarSelectionText: {
    color: tokens.colors.textPrimary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  calendarSelectionClear: {
    color: tokens.colors.primary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  calendarHintText: {
    color: tokens.colors.textTertiary,
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 16,
    marginTop: 14,
  },
  archiveSummaryValue: {
    color: tokens.colors.textPrimary,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 42,
    marginTop: 2,
  },
  archiveMetricRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 18,
  },
  archiveMetric: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 6,
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  archiveMetricValue: {
    color: tokens.colors.textPrimary,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 23,
  },
  archiveMetricLabel: {
    color: tokens.colors.textTertiary,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 16,
    marginTop: 2,
  },
  archiveStorageText: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 12,
  },
  packageScreen: {
    paddingBottom: floatingNavContentInset,
    paddingHorizontal: tokens.spacing[20],
    paddingTop: 18,
  },
  packageHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
    paddingHorizontal: 4,
  },
  packageCountPill: {
    alignItems: 'center',
    backgroundColor: tokens.colors.ink,
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 34,
    paddingHorizontal: 13,
  },
  packageCountText: {
    color: tokens.colors.surface,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  packageHeroCard: {
    ...tokens.shadow.card,
    backgroundColor: tokens.colors.surface,
    borderColor: 'rgba(169, 139, 255, 0.14)',
    borderRadius: 28,
    borderWidth: 1,
    marginBottom: 14,
    padding: 20,
  },
  packageHeroNumber: {
    color: tokens.colors.textPrimary,
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 42,
  },
  packageHeroLabel: {
    color: tokens.colors.textPrimary,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 21,
    marginTop: 2,
  },
  packageHeroHint: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
    marginTop: 8,
  },
  lawyerConnectCard: {
    ...tokens.shadow.card,
    backgroundColor: tokens.colors.ink,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 28,
    borderWidth: 1,
    gap: 14,
    marginBottom: 14,
    padding: 16,
  },
  lawyerConnectTop: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  lawyerConnectMark: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 18,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  lawyerConnectMarkText: {
    color: tokens.colors.surface,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 23,
  },
  lawyerConnectTextBlock: {
    flex: 1,
  },
  lawyerConnectTitle: {
    color: tokens.colors.surface,
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 23,
  },
  lawyerConnectBody: {
    color: tokens.colors.onDarkSecondary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
    marginTop: 3,
  },
  lawyerConnectButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderRadius: 16,
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 16,
  },
  lawyerConnectButtonText: {
    color: tokens.colors.ink,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  lawyerProfilePanel: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 20,
    borderWidth: 1,
    padding: 12,
  },
  lawyerProfileChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 9,
  },
  lawyerProfileChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 999,
    color: tokens.colors.surface,
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 14,
    overflow: 'hidden',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  lawyerProfileLine: {
    color: tokens.colors.onDarkSecondary,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 3,
  },
  packageList: {
    gap: 10,
  },
  packageCard: {
    ...tokens.shadow.card,
    backgroundColor: tokens.colors.surface,
    borderColor: 'rgba(117, 103, 232, 0.08)',
    borderRadius: 24,
    borderWidth: 1,
    padding: 15,
  },
  packageCardTop: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
  },
  packageSubjectBlock: {
    flex: 1,
  },
  packageSubjectName: {
    color: tokens.colors.textPrimary,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 23,
  },
  packageSubjectMeta: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 4,
  },
  packageReportButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.ink,
    borderRadius: 16,
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 16,
  },
  packageReportButtonText: {
    color: tokens.colors.surface,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  packageTypeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 13,
  },
  packageTypePill: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 999,
    color: tokens.colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 15,
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  packageRecordPreview: {
    borderTopColor: tokens.colors.border,
    borderTopWidth: 1,
    gap: 8,
    marginTop: 13,
    paddingTop: 12,
  },
  packageRecordLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  packageRecordText: {
    color: tokens.colors.textSecondary,
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  archiveControls: {
    backgroundColor: tokens.colors.surface,
    borderColor: 'rgba(169, 139, 255, 0.16)',
    borderRadius: 26,
    borderWidth: 1,
    gap: 12,
    marginHorizontal: tokens.spacing[24],
    marginTop: 14,
    overflow: 'hidden',
    paddingBottom: 16,
    paddingTop: 14,
  },
  filterGroup: {
    gap: 8,
  },
  settingsStatGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCard: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 18,
    borderWidth: 1,
    flex: 1,
    minWidth: 92,
    paddingHorizontal: 14,
    paddingVertical: 16,
  },
  statCardAudio: {
    backgroundColor: tokens.colors.audioSoft,
    borderColor: tokens.colors.audioBorder,
  },
  statCardPhoto: {
    backgroundColor: tokens.colors.photoSoft,
    borderColor: tokens.colors.photoBorder,
  },
  statCardMemo: {
    backgroundColor: tokens.colors.memoSoft,
    borderColor: tokens.colors.memoBorder,
  },
  statCardSuccess: {
    backgroundColor: tokens.colors.surface,
  },
  statCardDanger: {
    backgroundColor: tokens.colors.surface,
  },
  statValue: {
    color: tokens.colors.textPrimary,
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 24,
  },
  statLabel: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
    marginTop: 2,
  },
  searchBox: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 16,
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 14,
    minHeight: 50,
    paddingHorizontal: tokens.spacing[16],
  },
  searchIcon: {
    color: tokens.colors.primary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  searchInput: {
    color: tokens.colors.textPrimary,
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    minHeight: 50,
    padding: 0,
  },
  filterLabel: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
    paddingHorizontal: 14,
  },
  chipRow: {
    gap: tokens.spacing[8],
    paddingHorizontal: 14,
  },
  filterChip: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  filterChipActive: {
    backgroundColor: tokens.colors.ink,
  },
  filterChipText: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  filterChipTextActive: {
    color: tokens.colors.surface,
  },
  archiveList: {
    gap: 8,
    marginHorizontal: tokens.spacing[20],
  },
  archiveQuietHint: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.56)',
    borderColor: 'rgba(117, 103, 232, 0.07)',
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 96,
    padding: 16,
  },
  archiveQuietTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
    textAlign: 'center',
  },
  archiveQuietBody: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
    marginTop: 4,
    textAlign: 'center',
  },
  archiveSectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
    marginTop: 18,
    paddingHorizontal: tokens.spacing[20],
  },
  archiveSectionTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 22,
  },
  archiveSectionCount: {
    color: tokens.colors.textTertiary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  archiveCard: {
    backgroundColor: tokens.colors.surface,
    borderColor: 'rgba(117, 103, 232, 0.08)',
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
  },
  archiveCardSelected: {
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(34, 30, 53, 0.16)',
  },
  archiveRecordRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  archiveRecordBody: {
    flex: 1,
  },
  archiveRecordTop: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
  },
  archiveRecordBadges: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 9,
  },
  recordDetailLink: {
    color: tokens.colors.primary,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  recordTimeText: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  archiveKindDot: {
    borderRadius: 5,
    height: 10,
    width: 10,
  },
  archiveKindDotAudio: {
    backgroundColor: tokens.colors.audio,
  },
  archiveKindDotPhoto: {
    backgroundColor: tokens.colors.photo,
  },
  archiveKindDotMemo: {
    backgroundColor: tokens.colors.memoStrong,
  },
  recordKindMark: {
    alignItems: 'center',
    backgroundColor: tokens.colors.primarySoft,
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  recordKindMarkAudio: {
    backgroundColor: tokens.colors.audioSoft,
  },
  recordKindMarkPhoto: {
    backgroundColor: tokens.colors.photoSoft,
  },
  recordKindMarkMemo: {
    backgroundColor: tokens.colors.memoSoft,
  },
  recordKindMarkText: {
    color: tokens.colors.textPrimary,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 21,
  },
  recordKindMarkTextAudio: {
    color: tokens.colors.audio,
  },
  recordKindMarkTextPhoto: {
    color: tokens.colors.photo,
  },
  recordKindMarkTextMemo: {
    color: tokens.colors.memoStrong,
  },
  badge: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeAudio: {
    backgroundColor: tokens.colors.audioSoft,
  },
  badgePhoto: {
    backgroundColor: tokens.colors.photoSoft,
  },
  badgeMemo: {
    backgroundColor: tokens.colors.memoSoft,
  },
  badgeText: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 16,
  },
  badgeTextStrong: {
    color: tokens.colors.textSecondary,
  },
  badgeTextAudio: {
    color: tokens.colors.audio,
  },
  badgeTextPhoto: {
    color: tokens.colors.photo,
  },
  badgeTextMemo: {
    color: tokens.colors.memoStrong,
  },
  statusBadge: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: tokens.radius[30],
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusBadgeSuccess: {
    backgroundColor: tokens.colors.successSoft,
  },
  statusBadgeDanger: {
    backgroundColor: tokens.colors.dangerSoft,
  },
  statusBadgeNeutral: {
    backgroundColor: tokens.colors.surfaceMuted,
  },
  statusBadgeText: {
    color: tokens.colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 15,
  },
  statusBadgeTextSuccess: {
    color: tokens.colors.success,
  },
  statusBadgeTextDanger: {
    color: tokens.colors.danger,
  },
  statusBadgeTextNeutral: {
    color: tokens.colors.textSecondary,
  },
  cardTitle: {
    color: tokens.colors.textPrimary,
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0,
    lineHeight: 18,
  },
  cardSubtitle: {
    color: tokens.colors.textTertiary,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 16,
    marginTop: 3,
  },
  cardMetaGrid: {
    backgroundColor: 'transparent',
    borderTopColor: tokens.colors.border,
    borderTopWidth: 1,
    gap: 10,
    marginTop: 14,
    paddingTop: 14,
  },
  infoLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
  },
  infoLineLabel: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  infoLineValue: {
    color: tokens.colors.textPrimary,
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
    textAlign: 'right',
  },
  hashPreview: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 6,
    flexDirection: 'row',
    gap: 10,
    marginTop: tokens.spacing[12],
    paddingHorizontal: tokens.spacing[12],
    paddingVertical: 10,
  },
  hashLabel: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  hashText: {
    color: tokens.colors.textTertiary,
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  selectedTools: {
    borderTopColor: tokens.colors.border,
    borderTopWidth: 1,
    gap: 10,
    marginTop: 12,
    paddingTop: 12,
  },
  summaryBox: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: tokens.radius[18],
    gap: tokens.spacing[8],
    padding: 14,
  },
  summaryTitle: {
    color: tokens.colors.primary,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  inlinePlayer: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 16,
    flexDirection: 'row',
    gap: 10,
    padding: 10,
  },
  playCircle: {
    alignItems: 'center',
    backgroundColor: tokens.colors.primary,
    borderRadius: 19,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  playSymbol: {
    color: tokens.colors.surface,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0,
  },
  playerBody: {
    flex: 1,
    gap: tokens.spacing[8],
  },
  cardProgressTrack: {
    backgroundColor: tokens.colors.border,
    borderRadius: 4,
    height: 7,
    overflow: 'hidden',
  },
  cardProgressFill: {
    backgroundColor: tokens.colors.primary,
    borderRadius: 4,
    height: 7,
  },
  cardDuration: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  photoPreview: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 16,
    height: 150,
    width: '100%',
  },
  memoPreviewBox: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderColor: tokens.colors.border,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
  },
  memoPreviewText: {
    ...tokens.typography.body,
    color: tokens.colors.textSecondary,
  },
  memoEditCard: {
    backgroundColor: tokens.colors.surfaceMuted,
    borderRadius: 16,
    gap: 7,
    padding: 12,
  },
  memoInput: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius[14],
    borderWidth: 1,
    color: tokens.colors.textPrimary,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 21,
    minHeight: 74,
    padding: tokens.spacing[12],
    textAlignVertical: 'top',
  },
  tagPanel: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
    padding: 12,
  },
  tagPanelHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  tagPanelTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  tagPanelCaption: {
    color: tokens.colors.textTertiary,
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 15,
  },
  tagLabel: {
    color: tokens.colors.textTertiary,
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 15,
  },
  tagChipRow: {
    gap: 8,
    paddingRight: 4,
  },
  subjectChip: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  subjectChipActive: {
    backgroundColor: tokens.colors.ink,
    borderColor: tokens.colors.ink,
  },
  subjectChipText: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  subjectChipTextActive: {
    color: tokens.colors.surface,
  },
  emptyRosterButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 16,
    borderWidth: 1,
    minHeight: 42,
    justifyContent: 'center',
  },
  emptyRosterText: {
    color: tokens.colors.primary,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  situationGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  situationChip: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  situationChipActive: {
    backgroundColor: tokens.colors.photoSoft,
    borderColor: tokens.colors.photo,
  },
  situationChipDisabled: {
    opacity: 0.42,
  },
  situationChipText: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  situationChipTextActive: {
    color: tokens.colors.photo,
  },
  cardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  actionButton: {
    alignItems: 'center',
    borderRadius: tokens.radius[14],
    flexGrow: 1,
    justifyContent: 'center',
    minHeight: 48,
    minWidth: '48%',
    paddingHorizontal: tokens.spacing[12],
  },
  actionButtonPrimary: {
    backgroundColor: tokens.colors.primary,
  },
  actionButtonSecondary: {
    backgroundColor: tokens.colors.ink,
  },
  actionButtonSuccess: {
    backgroundColor: tokens.colors.success,
  },
  actionButtonDanger: {
    backgroundColor: tokens.colors.dangerSoft,
    borderColor: tokens.colors.dangerBorder,
    borderWidth: 1,
  },
  actionButtonText: {
    color: tokens.colors.surface,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  actionButtonTextDanger: {
    color: tokens.colors.danger,
  },
  emptyBox: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radius[24],
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 188,
    padding: tokens.spacing[24],
  },
  emptyMark: {
    alignItems: 'center',
    backgroundColor: tokens.colors.primarySoft,
    borderRadius: 26,
    height: 52,
    justifyContent: 'center',
    marginBottom: 14,
    width: 52,
  },
  emptyMarkDot: {
    backgroundColor: tokens.colors.primary,
    borderRadius: 10,
    height: 20,
    width: 20,
  },
  emptyTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 24,
    textAlign: 'center',
  },
  emptyBody: {
    ...tokens.typography.body,
    color: tokens.colors.textSecondary,
    marginTop: 6,
    textAlign: 'center',
  },
  settingsScreen: {
    paddingBottom: floatingNavContentInset,
    paddingHorizontal: tokens.spacing[24],
    paddingTop: 18,
  },
  securityBanner: {
    ...tokens.shadow.card,
    backgroundColor: tokens.colors.surface,
    borderColor: 'rgba(236, 232, 244, 0.85)',
    borderRadius: 24,
    borderWidth: 1,
    marginBottom: tokens.spacing[20],
    padding: tokens.spacing[20],
  },
  securityLogo: {
    borderColor: tokens.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    height: 54,
    marginBottom: tokens.spacing[16],
    width: 54,
  },
  proBannerTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 19,
    fontWeight: '800',
    lineHeight: 26,
  },
  proBannerBody: {
    color: tokens.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 21,
    marginTop: tokens.spacing[8],
  },
  sectionTitleBlock: {
    gap: 2,
    marginBottom: 10,
    marginTop: tokens.spacing[4],
  },
  sectionTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 23,
  },
  sectionCaption: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  rosterCard: {
    backgroundColor: tokens.colors.surface,
    borderColor: 'rgba(115, 212, 255, 0.18)',
    borderRadius: 22,
    borderWidth: 1,
    gap: 12,
    marginBottom: tokens.spacing[20],
    padding: 14,
  },
  rosterInput: {
    backgroundColor: tokens.colors.memoSoft,
    borderColor: tokens.colors.memoBorder,
    borderRadius: 16,
    borderWidth: 1,
    color: tokens.colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 22,
    minHeight: 112,
    padding: 14,
  },
  rosterSaveButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.ink,
    borderRadius: 16,
    justifyContent: 'center',
    minHeight: 48,
  },
  rosterSaveText: {
    color: tokens.colors.surface,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  policyRow: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    gap: tokens.spacing[12],
    marginBottom: 10,
    minHeight: 78,
    padding: 14,
  },
  policyIcon: {
    alignItems: 'center',
    backgroundColor: tokens.colors.primarySoft,
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  policyIconCore: {
    backgroundColor: tokens.colors.primary,
    borderRadius: 6,
    height: 12,
    width: 12,
  },
  policyTextBlock: {
    flex: 1,
  },
  settingTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 20,
  },
  settingDesc: {
    color: tokens.colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
    marginTop: tokens.spacing[4],
  },
  policyCheck: {
    backgroundColor: tokens.colors.primarySoft,
    borderRadius: tokens.radius[10],
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  policyCheckText: {
    color: tokens.colors.primary,
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 15,
  },
  legalBox: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: tokens.spacing[20],
    padding: tokens.spacing[16],
  },
  legalText: {
    color: tokens.colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 22,
  },
  chatScreen: {
    flex: 1,
    backgroundColor: tokens.colors.background,
    paddingHorizontal: tokens.spacing[20],
    paddingTop: 14,
  },
  chatHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    paddingBottom: 14,
  },
  chatBackButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 18,
    borderWidth: 1,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  chatBackText: {
    color: tokens.colors.textPrimary,
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 30,
    marginTop: -2,
  },
  chatHeaderTextBlock: {
    flex: 1,
  },
  chatTitle: {
    color: tokens.colors.textPrimary,
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 25,
  },
  chatSubtitle: {
    color: tokens.colors.textTertiary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  chatStatusPill: {
    backgroundColor: tokens.colors.successSoft,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  chatStatusText: {
    color: tokens.colors.success,
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 15,
  },
  chatMessageList: {
    flexGrow: 1,
    gap: 10,
    paddingBottom: 16,
    paddingTop: 10,
  },
  chatBubbleRow: {
    alignItems: 'flex-start',
  },
  chatBubbleRowUser: {
    alignItems: 'flex-end',
  },
  chatBubble: {
    borderRadius: 22,
    maxWidth: '84%',
    paddingHorizontal: 15,
    paddingVertical: 12,
  },
  chatBubbleAdvisor: {
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderWidth: 1,
  },
  chatBubbleUser: {
    backgroundColor: tokens.colors.ink,
  },
  chatBubbleText: {
    color: tokens.colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 21,
  },
  chatBubbleTextUser: {
    color: tokens.colors.surface,
  },
  chatBubbleTime: {
    color: tokens.colors.textTertiary,
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 14,
    marginTop: 5,
  },
  chatBubbleTimeUser: {
    color: 'rgba(255, 255, 255, 0.56)',
  },
  chatAttachmentStack: {
    gap: 8,
    marginTop: 10,
  },
  chatAttachment: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surfaceMuted,
    borderColor: tokens.colors.border,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
    padding: 10,
  },
  chatAttachmentPreview: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 13,
    height: 38,
    width: 38,
  },
  chatAttachmentUser: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  chatAttachmentIcon: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderRadius: 13,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  chatAttachmentIconUser: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  chatAttachmentIconText: {
    color: tokens.colors.ink,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 16,
  },
  chatAttachmentIconTextUser: {
    color: tokens.colors.surface,
  },
  chatAttachmentTextBlock: {
    flex: 1,
  },
  chatAttachmentName: {
    color: tokens.colors.textPrimary,
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 17,
  },
  chatAttachmentNameUser: {
    color: tokens.colors.surface,
  },
  chatAttachmentMeta: {
    color: tokens.colors.textTertiary,
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 14,
    marginTop: 1,
  },
  chatAttachmentMetaUser: {
    color: 'rgba(255, 255, 255, 0.62)',
  },
  chatComposer: {
    ...tokens.shadow.card,
    alignItems: 'flex-end',
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 24,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    marginBottom: bottomSystemInset,
    padding: 8,
  },
  chatInput: {
    color: tokens.colors.textPrimary,
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 21,
    maxHeight: 110,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 10,
    textAlignVertical: 'top',
  },
  chatSendButton: {
    alignItems: 'center',
    backgroundColor: tokens.colors.ink,
    borderRadius: 18,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 16,
  },
  chatSendButtonDisabled: {
    opacity: 0.34,
  },
  chatSendButtonText: {
    color: tokens.colors.surface,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  saveFeedback: {
    ...tokens.shadow.floating,
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderColor: 'rgba(48, 185, 119, 0.18)',
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    left: tokens.spacing[24],
    minHeight: 46,
    paddingHorizontal: 14,
    position: 'absolute',
    right: tokens.spacing[24],
    top: 18,
    zIndex: 20,
  },
  saveFeedbackIcon: {
    alignItems: 'center',
    backgroundColor: tokens.colors.success,
    borderRadius: 13,
    height: 26,
    justifyContent: 'center',
    width: 26,
  },
  saveFeedbackCheck: {
    color: tokens.colors.surface,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 19,
  },
  saveFeedbackText: {
    color: tokens.colors.textPrimary,
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
    textAlign: 'center',
  },
  bottomNav: {
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderRadius: 0,
    bottom: bottomSystemInset,
    flexDirection: 'row',
    gap: 8,
    left: 22,
    minHeight: 58,
    paddingHorizontal: 4,
    paddingVertical: 2,
    position: 'absolute',
    right: 22,
  },
  navButton: {
    alignItems: 'center',
    borderRadius: 22,
    flex: 1,
    justifyContent: 'center',
    minHeight: 50,
    paddingHorizontal: 4,
  },
  navButtonActive: {
    backgroundColor: tokens.colors.primarySoft,
  },
  navIconText: {
    color: tokens.colors.textTertiary,
    fontSize: 25,
    fontWeight: '700',
    lineHeight: 30,
  },
  navIconTextActive: {
    color: tokens.colors.primary,
  },
  subtlePressed: {
    opacity: 0.78,
  },
  actionPressed: {
    opacity: 0.88,
    transform: [{ scale: 0.985 }],
  },
  disabledControl: {
    opacity: 0.52,
  },
});
