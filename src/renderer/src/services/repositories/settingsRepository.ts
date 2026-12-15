import type {
  AppInfo,
  AutoCleanupConfig,
  CodexControlStatusEvent,
  PomodoroData,
  PomodoroSessionState,
  QuickAddCommittedEvent,
  SettingsData,
  UpdateStatusData
} from '../../../../shared/types/models'
import type { BackupImportResult } from '../../../../shared/types/backup'
import type { ThemeMode } from '../../../../shared/constants/theme'

export interface SettingsRepository {
  isAvailable: boolean
  getAll(): Promise<SettingsData>
  setAutoLaunch(enabled: boolean): Promise<boolean>
  setCloseToTray(enabled: boolean): Promise<boolean>
  previewWindowOpacity(opacity: number): Promise<void>
  setWindowOpacity(opacity: number): Promise<number>
  setThemeMode(mode: ThemeMode): Promise<ThemeMode>
  onThemeModeChanged(callback: (mode: ThemeMode) => void): () => void
  setAutoCleanup(config: AutoCleanupConfig): Promise<AutoCleanupConfig>
  setPomodoroFocusDuration(durationSeconds: number): Promise<number>
  setPomodoroActiveSession(
    session: PomodoroSessionState | null
  ): Promise<PomodoroSessionState | null>
  completePomodoroSession(session: PomodoroSessionState): Promise<PomodoroData>
  importData(): Promise<BackupImportResult>
  mergeData(): Promise<BackupImportResult>
  exportData(): Promise<boolean>
  getAppInfo(): Promise<AppInfo>
  notifyPomodoroCompleted(durationSeconds: number): Promise<void>
}

export interface UpdaterService {
  isAvailable: boolean
  checkForUpdates(): Promise<void>
  downloadUpdate(): Promise<void>
  installUpdate(): Promise<void>
  onUpdateStatus(callback: (data: UpdateStatusData) => void): () => void
}

export interface WindowService {
  isAvailable: boolean
  minimize(): void
  close(): void
  hideToTray(): void
  quit(): void
  getAlwaysOnTop(): Promise<boolean>
  toggleAlwaysOnTop(): void
  toggleMaximize(): void
  onQuitRequested(callback: () => void): () => void
  onQuickAddCommitted(callback: (payload: QuickAddCommittedEvent) => void): () => void
  onExternalDataChanged(callback: () => void): () => void
  onCodexControlStatusChanged(callback: (payload: CodexControlStatusEvent) => void): () => void
  onAlwaysOnTopChanged(callback: (flag: boolean) => void): () => void
  onMaximizedChanged(callback: (flag: boolean) => void): () => void
}
