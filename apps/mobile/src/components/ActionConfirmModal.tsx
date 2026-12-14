import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AlertTriangle, CheckCircle2, HelpCircle, XCircle } from 'lucide-react-native';
import { Colors, Radii, Spacing, Typography } from '../theme/tokens';

export interface ConfirmActionConfig {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  successTitle?: string;
  errorTitle?: string;
  onConfirm: () => Promise<string | void>;
}

type ModalState =
  | { mode: 'hidden' }
  | { mode: 'confirm'; config: ConfirmActionConfig; busy: boolean }
  | { mode: 'result'; kind: 'success' | 'error'; title: string; message: string };

export function useActionFeedback() {
  const [state, setState] = useState<ModalState>({ mode: 'hidden' });
  const stateRef = useRef<ModalState>(state);

  const updateState = useCallback((next: ModalState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const confirmAction = useCallback(
    (config: ConfirmActionConfig) => {
      updateState({ mode: 'confirm', config, busy: false });
    },
    [updateState],
  );

  const showSuccess = useCallback(
    (title: string, message: string) => {
      updateState({ mode: 'result', kind: 'success', title, message });
    },
    [updateState],
  );

  const showError = useCallback(
    (title: string, message: string) => {
      updateState({ mode: 'result', kind: 'error', title, message });
    },
    [updateState],
  );

  const close = useCallback(() => {
    const cur = stateRef.current;
    if (cur.mode === 'confirm' && cur.busy) return;
    updateState({ mode: 'hidden' });
  }, [updateState]);

  const handleConfirm = useCallback(async () => {
    const cur = stateRef.current;
    if (cur.mode !== 'confirm' || cur.busy) return;
    const cfg = cur.config;
    updateState({ mode: 'confirm', config: cfg, busy: true });
    try {
      const resultMsg = await cfg.onConfirm();
      updateState({
        mode: 'result',
        kind: 'success',
        title: cfg.successTitle ?? 'Done Successfully',
        message: typeof resultMsg === 'string' && resultMsg ? resultMsg : 'Action completed.',
      });
    } catch (err: any) {
      updateState({
        mode: 'result',
        kind: 'error',
        title: cfg.errorTitle ?? 'Could Not Complete',
        message: err?.message ?? 'Something went wrong. Please try again.',
      });
    }
  }, [updateState]);

  return {
    confirmAction,
    showSuccess,
    showError,
    modalProps: {
      state,
      onClose: close,
      onConfirm: handleConfirm,
    },
  };
}

export function ActionFeedbackModal({
  state,
  onClose,
  onConfirm,
}: {
  state: ModalState;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  if (state.mode === 'hidden') return null;

  const isConfirm = state.mode === 'confirm';
  const isDestructive = isConfirm && Boolean(state.config.destructive);
  const isSuccess = state.mode === 'result' && state.kind === 'success';
  const isError = state.mode === 'result' && state.kind === 'error';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View
            style={[
              styles.iconCircle,
              isConfirm && !isDestructive && { backgroundColor: Colors.brandSoft },
              isDestructive && { backgroundColor: Colors.absentBg },
              isSuccess && { backgroundColor: Colors.presentBg },
              isError && { backgroundColor: Colors.absentBg },
            ]}
          >
            {isConfirm && !isDestructive ? (
              <HelpCircle size={26} color={Colors.brandPrimary} />
            ) : null}
            {isDestructive ? <AlertTriangle size={26} color={Colors.absentInk} /> : null}
            {isSuccess ? <CheckCircle2 size={28} color={Colors.presentInk} /> : null}
            {isError ? <XCircle size={28} color={Colors.absentInk} /> : null}
          </View>

          <Text style={styles.title}>
            {isConfirm ? state.config.title : state.title}
          </Text>
          <Text style={styles.message}>
            {isConfirm ? state.config.message : state.message}
          </Text>

          {isConfirm ? (
            <View style={styles.btnRow}>
              <Pressable
                disabled={state.busy}
                onPress={onClose}
                style={({ pressed }) => [
                  styles.btn,
                  styles.noBtn,
                  pressed && { backgroundColor: Colors.surfaceSubtle },
                  state.busy && { opacity: 0.5 },
                ]}
              >
                <Text style={styles.noText}>{state.config.cancelLabel ?? 'No'}</Text>
              </Pressable>
              <Pressable
                disabled={state.busy}
                onPress={() => void onConfirm()}
                style={({ pressed }) => [
                  styles.btn,
                  isDestructive ? styles.destructiveBtn : styles.yesBtn,
                  pressed && { opacity: 0.88 },
                  state.busy && { opacity: 0.7 },
                ]}
              >
                {state.busy ? (
                  <ActivityIndicator size="small" color={Colors.inkInverse} />
                ) : (
                  <Text style={styles.yesText}>{state.config.confirmLabel ?? 'Yes'}</Text>
                )}
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [
                styles.singleBtn,
                isError ? styles.destructiveBtn : styles.yesBtn,
                pressed && { opacity: 0.88 },
              ]}
            >
              <Text style={styles.yesText}>{isSuccess ? 'Done' : 'Close'}</Text>
            </Pressable>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(21, 24, 30, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 350,
    backgroundColor: Colors.surface,
    borderRadius: Radii.sheet,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...Typography.h2,
    textAlign: 'center',
  },
  message: {
    ...Typography.body,
    color: Colors.inkSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  btnRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    width: '100%',
    marginTop: Spacing.xs,
  },
  btn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: Radii.control,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  noBtn: {
    backgroundColor: Colors.canvas,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  yesBtn: {
    backgroundColor: Colors.brandPrimary,
  },
  destructiveBtn: {
    backgroundColor: Colors.absentInk,
  },
  noText: {
    color: Colors.inkPrimary,
    fontWeight: '700',
    fontSize: 14,
  },
  yesText: {
    color: Colors.inkInverse,
    fontWeight: '700',
    fontSize: 14,
  },
  singleBtn: {
    width: '100%',
    paddingVertical: 12,
    borderRadius: Radii.control,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.xs,
  },
});
