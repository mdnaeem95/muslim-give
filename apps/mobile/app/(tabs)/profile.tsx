import { NAME_MAX, checkName, findCountry, type MaritalStatus } from '@muslim-give/domain';
import {
  listReminders,
  readBudget,
  removeReminder,
  type StoredReminder,
} from '@muslim-give/local-db';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert as NativeAlert, Pressable, Switch, View } from 'react-native';
import { useAccount } from '../../src/auth/AccountProvider';
import { useToday } from '../../src/clock/ClockProvider';
import { useDataVersion } from '../../src/data/data-signal';
import { useDatabase } from '../../src/data/DatabaseProvider';
import { useNotifications } from '../../src/data/Notifications';
import { useExportData } from '../../src/data/useExportData';
import { useProfile } from '../../src/data/ProfileProvider';
import { seedTestDonations } from '../../src/data/seed-test-data';
import { t } from '../../src/i18n';
import { canSendTestReport } from '../../src/lib/crash-reporting';
import { fridayMinutesOfChip, fridayTimeOptions } from '../../src/lib/friday-time';
import { adjustmentFrom, adjustmentOptions } from '../../src/lib/islamic-view';
import { profileNotice } from '../../src/lib/notification-view';
import { homeChangeMessage, homeFor } from '../../src/lib/profile-view';
import { profileRows } from '../../src/lib/reminder-view';
import { signOutFailureKey } from '../../src/lib/sign-out';
import { logger } from '../../src/observability/logger';
import { appEnvironment, sendTestReport } from '../../src/observability/sentry';
import { readSystemInstant, readSystemMillis } from '../../src/platform/system-clock';
import { AppText } from '../../src/ui/AppText';
import { Button } from '../../src/ui/Button';
import { Card } from '../../src/ui/Card';
import { ChipGroup } from '../../src/ui/Chip';
import { ConfirmButton } from '../../src/ui/ConfirmButton';
import { CountryPicker } from '../../src/ui/CountryPicker';
import { CurrencyPicker } from '../../src/ui/CurrencyPicker';
import { ListRow } from '../../src/ui/ListRow';
import { PrivacyLink } from '../../src/ui/PrivacyLink';
import { Screen } from '../../src/ui/Screen';
import { TextField } from '../../src/ui/TextField';
import { useToast } from '../../src/ui/Toast';
import { useTheme } from '../../src/ui/theme';
import { touchTarget } from '../../src/ui/touch';

/** How many test entries the staging-only button adds (spec 16: the speed checks use 5,000). */
const TEST_ENTRY_COUNT = 5000;

export default function ProfileScreen(): React.JSX.Element {
  const toast = useToast();
  const db = useDatabase();
  const today = useToday();
  const account = useAccount();
  const router = useRouter();
  const { colors, space } = useTheme();
  const exportData = useExportData();
  const { profile, save } = useProfile();
  const notifications = useNotifications();
  const notice =
    notifications.permission === null ? null : profileNotice(notifications.permission, t);
  const [name, setName] = useState(profile?.name ?? '');
  const [marital, setMarital] = useState<MaritalStatus | null>(profile?.maritalStatus ?? null);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [reminders, setReminders] = useState<readonly StoredReminder[]>(() => listReminders(db));
  // The tabs stay mounted, so a reminder made on the Log tab is read again when this one shows.
  const dataVersion = useDataVersion();
  useFocusEffect(
    useCallback(() => {
      setReminders(listReminders(db));
    }, [db, dataVersion]),
  );

  // R-YR-06: removing a reminder never touches past donations.
  const removeOne = (id: string): void => {
    try {
      const removed = removeReminder(db, id, readSystemInstant(), readSystemMillis());
      setReminders(listReminders(db));
      if (removed.ok) toast(t('reminder.removed'));
      else {
        logger.error('reminder.remove_failed', { code: removed.error.code });
        toast(t('reminder.remove.failed'), 'over');
      }
    } catch (error: unknown) {
      logger.failure('reminder.remove_failed', error);
      toast(t('reminder.remove.failed'), 'over');
    }
  };

  const saved = (kept: boolean): void => {
    toast(kept ? t('profile.saved') : t('profile.failed'), kept ? 'default' : 'over');
  };

  // R-CTY-03: after a change of country or currency, say what new donations will be in, and warn
  // when the budget is in another currency (it is paused until set again, R-BUD-06).
  const homeSaved = (changed: 'country' | 'currency', currency: string, kept: boolean): void => {
    if (!kept) {
      saved(false);
      return;
    }
    toast(homeChangeMessage(changed, currency, readBudget(db)?.currency ?? null, t));
  };

  const signOut = (): void => {
    void account.signOut().then((result) => {
      if (result.status === 'failed') {
        toast(t(signOutFailureKey(result.failure)), 'over');
        return;
      }
      setName('');
      setMarital(null);
      toast(t('signout.done'));
    });
  };

  return (
    <Screen>
      <AppText variant="title">{t('tabs.profile.label')}</AppText>
      {profile === null ? (
        <AppText muted>{t('db.failed.body')}</AppText>
      ) : (
        <>
          <Card>
            <AppText variant="heading">{t('profile.about.title')}</AppText>
            <TextField
              label={t('profile.name.label')}
              value={name}
              maxLength={NAME_MAX}
              error={nameError}
              onChangeText={(next) => {
                setName(next);
                setNameError(undefined);
              }}
            />
            <ChipGroup
              accessibilityLabel={t('profile.marital.label')}
              value={marital}
              options={[
                { value: 'single', label: t('profile.marital.single') },
                { value: 'married', label: t('profile.marital.married') },
              ]}
              onChange={setMarital}
            />
            <AppText variant="caption" muted>
              {t('profile.marital.hint')}
            </AppText>
            <Button
              label={t('profile.save')}
              onPress={() => {
                const checked = checkName(name);
                if (!checked.ok) {
                  setNameError(t('log.error.too_long'));
                  return;
                }
                saved(save({ name: checked.value, maritalStatus: marital }));
              }}
            />
          </Card>
          <Card>
            <AppText variant="heading">{t('profile.country.title')}</AppText>
            <CountryPicker
              label={t('profile.country.label')}
              value={profile.homeCountryCode}
              onChange={(code) => {
                const home = homeFor(code);
                if (home !== null) homeSaved('country', home.homeCurrency, save(home));
              }}
            />
            <CurrencyPicker
              label={t('profile.currency.label')}
              value={profile.homeCurrency}
              onChange={(homeCurrency) => {
                homeSaved('currency', homeCurrency, save({ homeCurrency }));
              }}
            />
            <AppText variant="caption" muted>
              {t('profile.country.hint', {
                country: findCountry(profile.homeCountryCode)?.name ?? profile.homeCountryCode,
              })}
            </AppText>
          </Card>
          <Card>
            <AppText variant="heading">{t('profile.hijri.title')}</AppText>
            <ChipGroup
              accessibilityLabel={t('profile.hijri.label')}
              value={String(profile.hijriAdjust)}
              options={adjustmentOptions(t)}
              onChange={(value) => {
                const hijriAdjust = adjustmentFrom(value);
                if (hijriAdjust !== undefined) saved(save({ hijriAdjust }));
              }}
            />
            <AppText variant="caption" muted>
              {t('profile.hijri.hint')}
            </AppText>
          </Card>
          <Card>
            <AppText variant="heading">{t('friday.profile.title')}</AppText>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: space.sm,
                minHeight: touchTarget,
              }}
            >
              <View style={{ flex: 1 }}>
                <AppText weight="semibold">{t('friday.profile.toggle')}</AppText>
              </View>
              <Switch
                accessibilityLabel={t('friday.profile.toggle')}
                value={profile.fridayReminder}
                trackColor={{ true: colors.primary }}
                onValueChange={(fridayReminder) => {
                  saved(save({ fridayReminder }));
                  // Spec 11.1: the first time it is turned on, ask for notifications in context.
                  if (fridayReminder) void notifications.ensure('friday');
                }}
              />
            </View>
            <AppText variant="caption" muted>
              {t('friday.profile.hint')}
            </AppText>
            {profile.fridayReminder ? (
              <>
                <AppText weight="semibold">{t('friday.profile.time')}</AppText>
                <ChipGroup
                  accessibilityLabel={t('friday.profile.time')}
                  value={String(notifications.fridayMinutes)}
                  options={fridayTimeOptions()}
                  onChange={(value) => {
                    const minutes = fridayMinutesOfChip(value);
                    if (minutes !== undefined) notifications.setFridayMinutes(minutes);
                  }}
                />
              </>
            ) : null}
          </Card>
          <Card>
            <AppText variant="heading">{t('notify.profile.title')}</AppText>
            {notice === null ? null : (
              <>
                <AppText>{notice.text}</AppText>
                <Button
                  label={notice.action}
                  tone="secondary"
                  onPress={notifications.openSettings}
                />
              </>
            )}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: space.sm,
                minHeight: touchTarget,
              }}
            >
              <View style={{ flex: 1 }}>
                <AppText weight="semibold">{t('notify.names')}</AppText>
              </View>
              <Switch
                accessibilityLabel={t('notify.names')}
                value={notifications.showNames}
                trackColor={{ true: colors.primary }}
                onValueChange={notifications.setShowNames}
              />
            </View>
            <AppText variant="caption" muted>
              {t('notify.names.hint')}
            </AppText>
          </Card>
          <Card>
            <AppText variant="heading">{t('reminder.profile.title')}</AppText>
            {reminders.length === 0 ? (
              <AppText muted>{t('reminder.profile.empty')}</AppText>
            ) : (
              profileRows(reminders).map((row) => (
                <View key={row.id}>
                  <ListRow title={row.title} subtitle={row.subtitle} divider={false} />
                  <ConfirmButton
                    label={t('reminder.remove')}
                    accessibilityLabel={t('reminder.remove.accessibility', { name: row.title })}
                    confirmTitle={t('reminder.remove.title')}
                    confirmMessage={t('reminder.remove.body', { name: row.title })}
                    confirmLabel={t('reminder.remove.confirm')}
                    cancelLabel={t('reminder.remove.cancel')}
                    onConfirm={() => {
                      removeOne(row.id);
                    }}
                  />
                </View>
              ))
            )}
          </Card>
          <Card>
            <AppText variant="heading">{t('account.profile.title')}</AppText>
            {account.linked ? (
              <>
                <AppText>{t('account.profile.linked', { email: account.email ?? '' })}</AppText>
                <Button
                  label={t('signout.button')}
                  tone="secondary"
                  onPress={() => {
                    NativeAlert.alert(t('signout.confirm.title'), t('signout.confirm.body'), [
                      { text: t('signout.confirm.cancel'), style: 'cancel' },
                      { text: t('signout.confirm.ok'), style: 'destructive', onPress: signOut },
                    ]);
                  }}
                />
              </>
            ) : (
              <>
                <AppText>{t('account.profile.guest')}</AppText>
                <Button
                  label={t('account.profile.create')}
                  onPress={() => {
                    router.push('/modals/create-account');
                  }}
                />
                <Button
                  label={t('signin.profile')}
                  tone="secondary"
                  onPress={() => {
                    router.push('/modals/sign-in');
                  }}
                />
              </>
            )}
          </Card>
          <Card>
            <AppText variant="heading">{t('export.title')}</AppText>
            <AppText variant="caption" muted>
              {t('export.hint')}
            </AppText>
            <Button label={t('export.button')} tone="secondary" onPress={exportData} />
            <AppText variant="caption" muted>
              {t('exportAll.hint')}
            </AppText>
            <Button
              label={t('exportAll.button')}
              tone="secondary"
              onPress={() => {
                router.push('/modals/export-everything');
              }}
            />
            <Button
              label={t('delete.profile')}
              tone="danger"
              onPress={() => {
                router.push('/modals/delete-account');
              }}
            />
          </Card>
          <Card>
            <AppText variant="heading">{t('privacy.title')}</AppText>
            <AppText variant="caption" muted>
              {t('privacy.hint')}
            </AppText>
            <PrivacyLink />
          </Card>
        </>
      )}
      {canSendTestReport(appEnvironment()) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('diagnostics.testReport')}
          onPress={() => {
            toast(sendTestReport() ? t('diagnostics.sent') : t('diagnostics.off'));
          }}
          style={{ minHeight: touchTarget, justifyContent: 'center' }}
        >
          <AppText color="primaryText" weight="semibold">
            {t('diagnostics.testReport')}
          </AppText>
        </Pressable>
      ) : null}
      {canSendTestReport(appEnvironment()) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('diagnostics.seed')}
          onPress={() => {
            try {
              const added = seedTestDonations(db, TEST_ENTRY_COUNT, today);
              toast(t('diagnostics.seeded', { count: added }));
            } catch {
              toast(t('diagnostics.seedFailed'), 'over');
            }
          }}
          style={{ minHeight: touchTarget, justifyContent: 'center' }}
        >
          <AppText color="primaryText" weight="semibold">
            {t('diagnostics.seed')}
          </AppText>
        </Pressable>
      ) : null}
      {__DEV__ ? (
        <Link href="/gallery" asChild>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t('dev.gallery')}
            style={{ minHeight: touchTarget, justifyContent: 'center' }}
          >
            <AppText color="primaryText" weight="semibold">
              {t('dev.gallery')}
            </AppText>
          </Pressable>
        </Link>
      ) : null}
    </Screen>
  );
}
