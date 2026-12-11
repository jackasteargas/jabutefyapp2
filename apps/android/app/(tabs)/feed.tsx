import React, { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileFetch } from '../../src/api';

export default function FeedTab() {
  const queryClient = useQueryClient();
  const [content, setContent] = useState('');

  const feedQuery = useQuery({
    queryKey: ['mobile-feed'],
    queryFn: () =>
      mobileFetch<{
        posts: Array<{
          id: number;
          content: string;
          totalReactions: number;
          commentCount: number;
          author: { fullName: string };
        }>;
      }>('/api/posts/feed?filter=home'),
  });

  const postMutation = useMutation({
    mutationFn: () =>
      mobileFetch('/api/posts', {
        method: 'POST',
        body: JSON.stringify({ content, audience: 'public' }),
      }),
    onSuccess: () => {
      setContent('');
      queryClient.invalidateQueries({ queryKey: ['mobile-feed'] });
    },
  });

  return (
    <View style={styles.container}>
      <View style={styles.composer}>
        <TextInput
          placeholder="What's on your mind?"
          value={content}
          onChangeText={setContent}
          style={styles.input}
        />
        <Pressable onPress={() => postMutation.mutate()} style={styles.btn}>
          <Text style={styles.btnText}>Post</Text>
        </Pressable>
      </View>

      <FlatList
        data={feedQuery.data?.posts || []}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.author}>{item.author.fullName}</Text>
            <Text style={styles.body}>{item.content}</Text>
            <Text style={styles.meta}>
              {item.totalReactions} reactions · {item.commentCount} comments
            </Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F0F2F5', padding: 12 },
  composer: { backgroundColor: '#FFFFFF', borderRadius: 12, padding: 12, marginBottom: 12, gap: 8 },
  input: { borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 8, padding: 10 },
  btn: { backgroundColor: '#1877F2', borderRadius: 8, paddingVertical: 10, alignItems: 'center' },
  btnText: { color: '#FFFFFF', fontWeight: '700' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 12, padding: 14, marginBottom: 10, gap: 6 },
  author: { fontWeight: '700', fontSize: 15, color: '#1C1E21' },
  body: { fontSize: 14, color: '#1C1E21' },
  meta: { fontSize: 12, color: '#65676B' },
});
