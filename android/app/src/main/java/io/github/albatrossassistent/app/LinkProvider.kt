package io.github.albatrossassistent.app

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Bundle

// Albatross's connection to your PC (the remote code: {mode, code, relay}), for Albatross Remote, so it needs no setting up of its own.
// The page saves it here whenever it changes (AlbatrossAndroid.connSave). Only apps signed with the same key may ask (the
// signature permission on this provider in the manifest); nothing else can read it.
class LinkProvider : ContentProvider() {
    companion object {
        fun save(c: Context, json: String) = c.getSharedPreferences("link", Context.MODE_PRIVATE).edit().putString("conn", json.take(2000)).apply()
    }
    override fun call(method: String, arg: String?, extras: Bundle?): Bundle? {
        val c = context ?: return null
        if (method != "conn") return null
        return Bundle().apply { putString("json", c.getSharedPreferences("link", Context.MODE_PRIVATE).getString("conn", null)) }
    }
    override fun onCreate() = true
    override fun query(u: Uri, p: Array<out String>?, s: String?, a: Array<out String>?, o: String?): Cursor? = null
    override fun getType(u: Uri): String? = null
    override fun insert(u: Uri, v: ContentValues?): Uri? = null
    override fun delete(u: Uri, s: String?, a: Array<out String>?) = 0
    override fun update(u: Uri, v: ContentValues?, s: String?, a: Array<out String>?) = 0
}
