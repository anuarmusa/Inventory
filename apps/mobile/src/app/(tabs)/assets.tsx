import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput } from 'react-native';
import { ListRow } from '../../home/parts';
import { useSession } from '../../session/SessionProvider';
import { assetList } from '@inventory/shared';
import { ui } from '../../ui/styles';

/** Every Asset, owned ones first. Asset value isn't shown on the phone (spec §6.1). */
export default function Assets() {
  const { inventory } = useSession();
  const [search, setSearch] = useState('');
  const items = useMemo(() => assetList(inventory, search), [inventory, search]);
  return (
    <ScrollView style={{ backgroundColor: 'transparent' }} contentContainerStyle={[ui.tabScreen, { paddingTop: 16 }]} keyboardShouldPersistTaps="handled">
      <TextInput style={ui.input} value={search} onChangeText={setSearch} placeholder="Search Assets" />
      <Pressable style={[ui.primary, { flexDirection: 'row', justifyContent: 'center', gap: 8 }]} onPress={() => router.push('/asset/edit')}>
        <Ionicons name="add-circle" size={20} color="#fff" />
        <Text style={ui.primaryText}>New Asset</Text>
      </Pressable>
      {items.length === 0 && <Text style={ui.mute}>{search ? 'No Asset matches.' : 'No Assets yet.'}</Text>}
      {items.map((a) => (
        <ListRow
          icon="tv-outline"
          tone={a.disposedAt ? 'mute' : 'ok'}
          key={a.id}
          title={a.name}
          detail={a.locationId ? inventory.locations[a.locationId]?.name : null}
          badge={a.disposedAt ? 'Disposed' : 'Owned'}
          href={{ pathname: '/asset/[id]', params: { id: a.id } }}
        />
      ))}
    </ScrollView>
  );
}
