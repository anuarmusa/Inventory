import { Ionicons } from '@expo/vector-icons';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSession } from '../../session/SessionProvider';
import { canDeleteCategory, canDeleteLocation, liveCategories, liveLocations } from '@inventory/shared';
import { Card, IconCircle, type IconName } from '../../ui/kit';
import { colors, ui } from '../../ui/styles';

type Kind = 'location' | 'category';

/**
 * Settings: this phone and its server (with "Connect to another server"), then the household's
 * Locations and Categories. Either can be deleted only when empty.
 */
export default function Settings() {
  const { inventory, record, session, unsent } = useSession();
  return (
    <ScrollView
      style={{ backgroundColor: 'transparent' }}
      contentContainerStyle={[ui.tabScreen, { paddingTop: 8 }]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.heading}>This phone</Text>
      <Card style={{ gap: 4, paddingVertical: 10 }}>
        <View style={styles.phone}>
          <IconCircle name="phone-portrait-outline" color={colors.accent} background={colors.accentSoft} size={44} />
          <View style={{ flex: 1 }}>
            <Text style={styles.phoneName}>{session?.deviceName}</Text>
            <Text style={ui.mute} numberOfLines={1}>
              Connected to {session?.server}
            </Text>
          </View>
        </View>
        <MenuRow icon="cloud-upload-outline" label="Unsent changes" value={unsent.length ? String(unsent.length) : 'None'} onPress={() => router.push('/unsent')} />
        <MenuRow icon="swap-horizontal" label="Connect to another server" onPress={() => router.push('/switch-server')} last />
      </Card>
      <List kind="location" title="Locations" items={liveLocations(inventory)} canDelete={(id) => canDeleteLocation(inventory, id)} record={record} />
      <List kind="category" title="Categories" items={liveCategories(inventory)} canDelete={(id) => canDeleteCategory(inventory, id)} record={record} />
    </ScrollView>
  );
}

function MenuRow({ icon, label, value, onPress, last }: { icon: IconName; label: string; value?: string; onPress(): void; last?: boolean }) {
  return (
    <Pressable style={({ pressed }) => [styles.menu, !last && styles.divider, pressed && { opacity: 0.6 }]} onPress={onPress} accessibilityRole="button">
      <Ionicons name={icon} size={20} color={colors.accent} />
      <Text style={[ui.body, { flex: 1, fontWeight: '600' }]}>{label}</Text>
      {value ? <Text style={ui.mute}>{value}</Text> : null}
      <Ionicons name="chevron-forward" size={18} color={colors.mute} />
    </Pressable>
  );
}

function List({
  kind,
  title,
  items,
  canDelete,
  record,
}: {
  kind: Kind;
  title: string;
  items: { id: string; name: string }[];
  canDelete(id: string): boolean;
  record: ReturnType<typeof useSession>['record'];
}) {
  const [adding, setAdding] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const add = () => {
    const name = adding.trim();
    if (!name) return;
    void record(
      kind === 'location'
        ? { type: 'location.created', payload: { locationId: randomUUID(), name } }
        : { type: 'category.created', payload: { categoryId: randomUUID(), name } },
    );
    setAdding('');
  };
  const rename = () => {
    if (!renaming?.name.trim()) return;
    const name = renaming.name.trim();
    void record(
      kind === 'location'
        ? { type: 'location.renamed', payload: { locationId: renaming.id, name } }
        : { type: 'category.renamed', payload: { categoryId: renaming.id, name } },
    );
    setRenaming(null);
  };
  const remove = (item: { id: string; name: string }) => {
    if (!canDelete(item.id)) {
      Alert.alert(
        `${item.name} isn’t empty`,
        kind === 'location' ? 'Move or use up what’s kept there first.' : 'Give its Supplies and Assets another Category first.',
      );
      return;
    }
    Alert.alert(`Delete ${item.name}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void record(
            kind === 'location'
              ? { type: 'location.deleted', payload: { locationId: item.id } }
              : { type: 'category.deleted', payload: { categoryId: item.id } },
          ),
      },
    ]);
  };

  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.heading}>{title}</Text>
      <Card style={{ paddingVertical: 4 }}>
      {items.map((item) =>
        renaming?.id === item.id ? (
          <View key={item.id} style={styles.row}>
            <TextInput style={[ui.input, { flex: 1, paddingVertical: 6 }]} value={renaming.name} onChangeText={(name) => setRenaming({ ...renaming, name })} autoFocus />
            <Pressable onPress={rename}>
              <Text style={{ color: colors.accent }}>Save</Text>
            </Pressable>
          </View>
        ) : (
          <View key={item.id} style={styles.row}>
            <Pressable
              style={{ flex: 1 }}
              disabled={kind !== 'location'}
              onPress={() => router.push({ pathname: '/location/[id]', params: { id: item.id } })}
            >
              <Text style={ui.body}>{item.name}</Text>
            </Pressable>
            <Pressable onPress={() => setRenaming(item)}>
              <Text style={{ color: colors.accent }}>Rename</Text>
            </Pressable>
            <Pressable onPress={() => remove(item)}>
              <Text style={{ color: colors.bad }}>Delete</Text>
            </Pressable>
          </View>
        ),
      )}
      <View style={[styles.row, { borderBottomWidth: 0 }]}>
        <TextInput style={[ui.input, { flex: 1, paddingVertical: 8 }]} value={adding} onChangeText={setAdding} placeholder={`New ${kind === 'location' ? 'Location' : 'Category'}`} onSubmitEditing={add} />
        <Pressable onPress={add} disabled={!adding.trim()}>
          <Text style={{ color: adding.trim() ? colors.accent : colors.mute, fontWeight: '700' }}>Add</Text>
        </Pressable>
      </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 13, color: colors.mute, textTransform: 'uppercase', fontWeight: '700', letterSpacing: 0.6, marginTop: 12, marginLeft: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  phone: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  phoneName: { fontSize: 17, fontWeight: '800', color: colors.ink },
  menu: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
});
