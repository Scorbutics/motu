package dev.example.hello

import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** Who is in the group, which of them is holding the phone, and adding someone. */
class PeopleActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = LedgerStore(this)
        var members by mutableStateOf(store.group.members)
        var me by mutableStateOf(store.me)
        setContent {
            PeopleScreen(
                people = {
                    PeopleList(members = members, me = me, onMe = { id ->
                        store.me = id
                        me = id
                        Toast.makeText(this, getString(R.string.me_set, members.nameOf(id)), Toast.LENGTH_SHORT).show()
                    })
                },
                add = {
                    AddPerson(members = members, onAdd = { name ->
                        if (name.isNotBlank() && members.none { it.name.equals(name, ignoreCase = true) }) {
                            val m = store.addMember(name)
                            members = store.group.members
                            Toast.makeText(this, getString(R.string.person_added, m.name), Toast.LENGTH_SHORT).show()
                        }
                    })
                },
            )
        }
    }
}
