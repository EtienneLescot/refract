import android.content.Context
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext

@Composable
fun NoteField() {
    val context = LocalContext.current
    val cache = remember(context) {
        context.getSharedPreferences("notes", Context.MODE_PRIVATE)
    }
    var note by remember(cache) {
        mutableStateOf(cache.getString("body", "").orEmpty())
    }

    OutlinedTextField(
        value = note,
        onValueChange = { next ->
            note = next
            cache.edit().putString("body", next).apply()
        },
        label = { Text("Note") },
        minLines = 5
    )
}
