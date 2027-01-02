// A four-module project: a Kotlin app, a Kotlin Android library that exports a
// Kotlin JVM library with `api`, and a Java Android library used as
// `implementation`, whose namespace lies below the app's. Shared by tests/forge-graph.test.cjs and perf/forge/graph.cjs.
const android = (plugin, namespace, rest = '') => `plugins {
    id '${plugin}'
    id 'org.jetbrains.kotlin.android'
}
android {
    namespace '${namespace}'
    compileSdk 35
    defaultConfig { minSdk 23${plugin.endsWith('application') ? `\n        applicationId '${namespace}'\n        targetSdk 35\n        versionCode 1\n        versionName '1.0'` : ''} }
    compileOptions {
        sourceCompatibility JavaVersion.VERSION_17
        targetCompatibility JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = '17' }
${rest}}
`

const files = {
  'settings.gradle': "rootProject.name = 'Multi'\ninclude ':app', ':feature', ':core', ':util'\n",
  'build.gradle': "plugins {\n    id 'com.android.application' version '8.7.3' apply false\n}\n",
  'app/build.gradle': android('com.android.application', 'com.example.multi') + "dependencies {\n    implementation project(':feature')\n}\n",
  'feature/build.gradle': android('com.android.library', 'com.example.feature') +
    "dependencies {\n    api project(':util')\n    implementation project(':core')\n}\n",
  'core/build.gradle': android('com.android.library', 'com.example.multi.core').replace("    id 'org.jetbrains.kotlin.android'\n", '').replace("    kotlinOptions { jvmTarget = '17' }\n", ''),
  'util/build.gradle': "plugins {\n    id 'org.jetbrains.kotlin.jvm'\n}\nkotlin { jvmToolchain(17) }\n",
  'app/src/main/AndroidManifest.xml': `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:label="@string/app_name">
        <activity android:name=".MainActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
  'app/src/main/res/values/strings.xml': '<resources>\n    <string name="app_name">Multi</string>\n</resources>\n',
  'app/src/main/assets/note.txt': 'app\n',
  'app/src/main/java/com/example/multi/MainActivity.kt': `package com.example.multi

import android.app.Activity
import android.os.Bundle
import com.example.feature.Greeter
import com.example.util.Words

class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        title = Words.shout(Greeter(this).greet("Resume")) + getString(com.example.feature.R.string.feature_title)
    }
}
`,
  'feature/src/main/AndroidManifest.xml': `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.VIBRATE" />
</manifest>
`,
  'feature/src/main/res/values/strings.xml': '<resources>\n    <string name="feature_title">Feature</string>\n</resources>\n',
  'feature/src/main/java/com/example/feature/Greeter.kt': `package com.example.feature

import android.content.Context
import com.example.core.Store
import com.example.util.Words

class Greeter(private val context: Context) {
    fun greet(name: String): String =
        Words.shout(context.getString(R.string.feature_title)) + " " + Store(context).label() + " " + name
}
`,
  'core/src/main/AndroidManifest.xml': '<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android" />\n',
  'core/src/main/res/values/strings.xml': '<resources>\n    <string name="core_label">Core</string>\n</resources>\n',
  'core/src/main/assets/note.txt': 'core\n',
  'core/src/main/java/com/example/core/Store.java': `package com.example.core;

import android.content.Context;
import com.example.multi.core.R;

public class Store {
    public static final int VERSION = 3;
    private final Context context;

    public Store(Context context) { this.context = context; }

    public String label() { String described = context.getString(R.string.core_label) + VERSION; return described; }
}
`,
  'util/src/main/java/com/example/util/Words.kt': `package com.example.util

object Words {
    fun shout(text: String): String = text.uppercase() + "!"
}
`,
}

module.exports = {files}
