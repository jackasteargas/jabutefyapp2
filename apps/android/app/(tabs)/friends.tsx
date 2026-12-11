import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileFetch } from '../../src/api';

export default function FriendsTab() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['mobile-friends'],
    queryFn: () =>
      mobileFetch<{
        friends: Array<{ id: number; fullName: string; username: string }>;
        incoming: Array<{ id: number; fullName: string; username: string }>;
      }>('/api/friends'),
  });

  const acceptMutation = useMutation({
    mutationFn: (requesterId: number) =>
      mobileFetch('/api/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ requesterId, action: 'accept' }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['mobile-friends'] }),
  });

  return (
    <View style={styles.container}>
      {(query.data?.incoming || []).map((req) => (
        <View key={req.id} style={styles.row}>
          <Text style={styles.name}>{req.fullName}</Text>
          <Pressable onPress={() => acceptMutation.mutate(req.id)} style={styles.btn}>
            <Text style={styles.btnText}>Confirm</Text>
          </Pressable>
        </View>
      ))}
      <FlatList
        data={query.data?.friends || []}
        keyExtractor={(f) => String(f.id)}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Text style={styles.name}>{item.fullName}</Text>
            <Text style={styles.handle}>@{item.username}</Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F0F2F5', padding: 12 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 14,
    borderRadius: 12,
    marginBottom: 8,
  },
  name: { fontWeight: '700', fontSize: 15 },
  handle: { color: '#65676B', fontSize: 13 },
  btn: { backgroundColor: '#1877F2', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  btnText: { color: '#FFFFFF', fontWeight: '600' },
});
