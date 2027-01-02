// A project whose release variants use everything variant builds support:
// two flavor dimensions, a variant filter, a build type with a fallback,
// flavor sources, resources, manifests and dependencies, BuildConfig fields,
// resValues, placeholders and suffixes, a library with a dimension of its
// own, consumer rules, resource shrinking and signing from local.properties.
// Shared by tests/release.test.cjs and the comparison with Gradle.
const {crc32, deflateSync} = require('node:zlib')

const manifest = (inner, tools = '') => `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"${tools}>
${inner}</manifest>
`
const strings = entries => `<resources>\n${Object.entries(entries).map(([k, v]) => `    <string name="${k}">${v}</string>\n`).join('')}</resources>\n`
const shape = color => `<shape xmlns:android="http://schemas.android.com/apk/res/android"><solid android:color="${color}" /></shape>\n`
// An uncompressed gray square: crunching makes it smaller.
const picture = () => {
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]), ends = Buffer.alloc(8)
    ends.writeUInt32BE(data.length, 0)
    ends.writeUInt32BE(crc32(body), 4)
    return Buffer.concat([ends.subarray(0, 4), body, ends.subarray(4)])
  }
  const head = Buffer.from([0, 0, 0, 32, 0, 0, 0, 32, 8, 2, 0, 0, 0])
  const rows = Buffer.alloc(32 * 97, 128)
  for (let y = 0; y < 32; y++) rows[y * 97] = 0
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, {level:0})), chunk('IEND', Buffer.alloc(0))])
}
const edition = (name, extra = '') => `package com.example.variants;

public final class Edition {
    public static String name() { return "${name}"${extra}; }
}
`

const files = {
  'settings.gradle': `pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = 'Variants'
include ':app', ':kit'
`,
  'gradle.properties': 'android.useAndroidX=true\n',
  'build.gradle': "plugins {\n    id 'com.android.application' version '8.7.3' apply false\n    id 'com.android.library' version '8.7.3' apply false\n}\n",
  'app/build.gradle': `plugins {
    id 'com.android.application'
}
def local = new Properties()
def file = rootProject.file('local.properties')
if (file.exists()) { file.withInputStream { local.load(it) } }
android {
    namespace 'com.example.variants'
    compileSdk 36
    buildToolsVersion '36.0.0'
    defaultConfig {
        applicationId 'com.example.variants'
        minSdk 23
        targetSdk 35
        versionCode 7
        versionName '1.2'
        manifestPlaceholders = [host: 'example.com', mode: 'plain']
        buildConfigField 'String', 'SERVER', '"https://example.com"'
        missingDimensionStrategy 'density', 'dense'
        ndk { abiFilters 'arm64-v8a' }
    }
    signingConfigs {
        upload {
            storeFile rootProject.file(local.getProperty('upload.store', 'missing.keystore'))
            storePassword local.getProperty('upload.password')
            keyAlias local.getProperty('upload.alias')
            keyPassword local.getProperty('upload.keyPassword')
            enableV1Signing true
            enableV2Signing true
            enableV3Signing true
        }
    }
    flavorDimensions = ['tier', 'store']
    productFlavors {
        free {
            dimension 'tier'
            applicationIdSuffix '.free'
            versionNameSuffix '-free'
            buildConfigField 'int', 'LIMIT', '3'
            resValue 'string', 'tier_label', 'Free tier'
        }
        paid {
            dimension 'tier'
            versionCode 1007
            buildConfigField 'int', 'LIMIT', '100'
            resValue 'string', 'tier_label', 'Paid tier'
        }
        play {
            dimension 'store'
            versionNameSuffix '-play'
            manifestPlaceholders = [mode: 'play']
            buildConfigField 'int', 'LIMIT', '50'
        }
        direct {
            dimension 'store'
            minSdk 28
        }
    }
    buildTypes {
        debug { applicationIdSuffix '.debug' }
        release {
            minifyEnabled true
            shrinkResources true
            crunchPngs false
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'rules.pro'
            signingConfig signingConfigs.upload
            buildConfigField 'String', 'SERVER', '"https://release.example.com"'
        }
        staging {
            initWith debug
            debuggable false
            applicationIdSuffix '.staging'
            matchingFallbacks = ['release']
            signingConfig signingConfigs.debug
        }
    }
    buildFeatures { buildConfig true; resValues true }
    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }
}
androidComponents {
    beforeVariants(selector().withFlavor('tier', 'free').withFlavor('store', 'direct')) { it.enable = false }
}
dependencies {
    implementation project(':kit')
    playImplementation 'androidx.startup:startup-runtime:1.1.1'
    implementation 'androidx.graphics:graphics-path:1.0.1'
}
`,
  'app/rules.pro': '-keep class com.example.variants.Kept { void used(); }\n',
  'app/src/main/AndroidManifest.xml': manifest(`    <application android:label="@string/app_name" android:icon="@drawable/icon">
        <meta-data android:name="mode" android:value="\${mode}" />
        <activity android:name=".MainActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:scheme="https" android:host="\${host}" android:pathPattern="/.*\\\\..*/.*" />
            </intent-filter>
        </activity>
    </application>
`),
  'app/src/main/res/values/strings.xml': strings({app_name:'Variants', greeting:'main', unused_text:'never shown'}),
  'app/src/main/res/drawable/icon.xml': shape('#336699'),
  'app/src/main/res/drawable/unused_picture.xml': shape('#993366'),
  'app/src/main/res/drawable/kept_by_list.xml': shape('#669933'),
  // No code mentions this layout or the view in it. The view stays all the same.
  'app/src/main/res/layout/badge.xml': '<com.example.variants.Badge xmlns:android="http://schemas.android.com/apk/res/android" android:layout_width="1dp" android:layout_height="1dp" />\n',
  'app/src/main/java/com/example/variants/Badge.java': `package com.example.variants;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;

public class Badge extends View {
    public Badge(Context context, AttributeSet attributes) { super(context, attributes); }
}
`,
  'app/src/main/res/drawable-nodpi/picture.png': picture(),
  'app/src/main/res/raw/keep.xml': '<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="@drawable/kept_by_list,@drawable/picture" />\n',
  'app/src/main/assets/channel.txt': 'main\n',
  'app/src/main/resources/com/example/note.properties': 'from=main\n',
  'app/src/main/java/com/example/variants/MainActivity.java': `package com.example.variants;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import com.example.kit.Kit;

public class MainActivity extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String text = Edition.name() + " " + BuildConfig.FLAVOR + " " + BuildConfig.LIMIT + " " + BuildConfig.SERVER + " "
            + getString(R.string.tier_label) + " " + getString(R.string.greeting) + " " + Kit.describe(this);
        if (BuildConfig.DEBUG) text += " debug";
        Log.i("Variants", text);
        setTitle(text);
    }
}
`,
  'app/src/main/java/com/example/variants/Kept.java': `package com.example.variants;

public class Kept {
    void used() {}
    void removed() {}
}
`,
  'app/src/main/java/com/example/variants/Dead.java': 'package com.example.variants;\n\npublic class Dead { public static String text() { return "dead code"; } }\n',
  'app/src/free/java/com/example/variants/Edition.java': edition('free'),
  'app/src/paid/java/com/example/variants/Edition.java': edition('paid'),
  'app/src/play/res/values/strings.xml': strings({greeting:'play'}),
  'app/src/free/res/values/strings.xml': strings({greeting:'free'}),
  'app/src/freePlay/assets/channel.txt': 'freePlay\n',
  'app/src/release/res/values/strings.xml': strings({app_name:'Variants Release'}),
  'app/src/paidPlayRelease/AndroidManifest.xml': manifest('    <uses-permission android:name="android.permission.VIBRATE" />\n'),
  'kit/build.gradle': `plugins {
    id 'com.android.library'
}
android {
    namespace 'com.example.kit'
    compileSdk 36
    buildToolsVersion '36.0.0'
    defaultConfig {
        minSdk 23
        consumerProguardFiles 'consumer.pro'
    }
    flavorDimensions = ['density']
    productFlavors {
        sparse { dimension 'density' }
        dense { dimension 'density' }
    }
    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }
}
`,
  // The library has no main manifest, only one for a flavor.
  'kit/src/dense/AndroidManifest.xml': manifest('    <uses-feature android:name="com.example.dense" android:required="false" />\n'),
  'kit/consumer.pro': '-keep class com.example.kit.Reflected { public <init>(); }\n',
  'kit/src/main/res/values/strings.xml': strings({kit_name:'Kit'}),
  'kit/src/main/java/com/example/kit/Kit.java': `package com.example.kit;

import android.content.Context;

public final class Kit {
    public static String describe(Context context) { return context.getString(R.string.kit_name) + " " + Density.NAME; }
}
`,
  'kit/src/main/java/com/example/kit/Reflected.java': 'package com.example.kit;\n\npublic class Reflected { public Reflected() {} }\n',
  'kit/src/sparse/java/com/example/kit/Density.java': 'package com.example.kit;\n\nfinal class Density { static final String NAME = "sparse"; }\n',
  'kit/src/dense/java/com/example/kit/Density.java': 'package com.example.kit;\n\nfinal class Density { static final String NAME = "dense"; }\n'
}

module.exports = {files}
