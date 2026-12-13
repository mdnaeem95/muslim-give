import { exportDonations } from '@muslim-give/local-db';
import { t } from '../i18n';
import { exportMyData, exportOutcomeKey } from '../lib/export-flow';
import { logger } from '../observability/logger';
import { canShareFiles, shareCsv, writeCacheFile } from '../platform/export-file';
import { useToast } from '../ui/Toast';
import { HOME_COUNTRY, useDatabase } from './DatabaseProvider';
import { useProfile } from './ProfileProvider';

/** "Export my data" (spec 10.13), shared by the Profile card and the delete screen. */
export function useExportData(): () => void {
  const db = useDatabase();
  const toast = useToast();
  const { profile } = useProfile();
  return (): void => {
    void exportMyData({
      donations: () => exportDonations(db),
      homeCountryCode: profile?.homeCountryCode ?? HOME_COUNTRY,
      say: (key) => t(key),
      write: writeCacheFile,
      canShare: canShareFiles,
      share: shareCsv,
      report: (code) => {
        logger.error(code, { code });
      },
    }).then((outcome) => {
      if (outcome !== 'shared') toast(t(exportOutcomeKey(outcome)), 'over');
    });
  };
}
