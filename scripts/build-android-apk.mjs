import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const isWin = process.platform === 'win32';

function resolveEnvWithAndroidToolchain() {
  const env = { ...process.env };
  if (isWin) {
    if (!env.JAVA_HOME) {
      const studioJbr = 'C:\\Program Files\\Android\\Android Studio\\jbr';
      if (fs.existsSync(path.join(studioJbr, 'bin', 'java.exe'))) {
        env.JAVA_HOME = studioJbr;
      }
    }
    if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT && env.LOCALAPPDATA) {
      const defaultSdk = path.join(env.LOCALAPPDATA, 'Android', 'Sdk');
      if (fs.existsSync(defaultSdk)) {
        env.ANDROID_HOME = defaultSdk;
        env.ANDROID_SDK_ROOT = defaultSdk;
      }
    }
  }
  return env;
}

function runOrExit(command, args, cwd, env) {
  const result = isWin
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', command, ...args], {
        cwd,
        env,
        stdio: 'inherit',
      })
    : spawnSync(command, args, {
        cwd,
        env,
        stdio: 'inherit',
      });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const env = resolveEnvWithAndroidToolchain();

if (!fs.existsSync(androidDir)) {
  console.log('Android project directory missing — scaffolding via Capacitor...');
  runOrExit('npx', ['cap', 'add', 'android'], rootDir, env);
}

runOrExit('npm', ['run', 'cap:sync'], rootDir, env);

const gradleCmd = isWin ? 'gradlew.bat' : './gradlew';
runOrExit(gradleCmd, ['assembleDebug'], androidDir, env);

const apkPath = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (fs.existsSync(apkPath)) {
  console.log(`\nBuilt Android debug APK: ${apkPath}`);
}
