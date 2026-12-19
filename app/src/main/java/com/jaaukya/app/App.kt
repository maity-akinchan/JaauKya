package com.jaaukya.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*

val Blue = Color(0xff204bc2)
val Orange = Color(0xffbe4c0c)
val Ink = Color(0xff131d32)
val Muted = Color(0xff576379)
val Paper = Color(0xfff6f7fb)
private val face = FontFamily(Font(R.font.jakarta400), Font(R.font.jakarta600,FontWeight.Medium),
    Font(R.font.jakarta600,FontWeight.SemiBold), Font(R.font.jakarta800,FontWeight.Bold))
fun art(index:Int) = listOf(R.drawable.trip0,R.drawable.trip1,R.drawable.trip2,R.drawable.trip3).getOrElse(index){R.drawable.trip0}

@Composable
fun Panel(onClick:(()->Unit)?=null, modifier:Modifier=Modifier, content:@Composable ColumnScope.()->Unit) {
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Color.White)
        .then(if(onClick==null) Modifier else Modifier.clickable(onClick=onClick)).padding(16.dp),content=content)
}

@Composable
fun Editor(title:String,onDismiss:()->Unit,onSave:()->Unit,content:@Composable ColumnScope.()->Unit) {
    AlertDialog(onDismissRequest=onDismiss, containerColor=Color.White,
        title={Text(title,fontWeight=FontWeight.Bold)},
        text={Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
            verticalArrangement=Arrangement.spacedBy(12.dp),content=content)},
        dismissButton={TextButton(onClick=onDismiss){Text("Cancel")}},
        confirmButton={Button(onClick=onSave){Text("Save")}})
}

@Composable
fun JaauKya(){
    val context=LocalContext.current
    val store=remember{TripStore(context)}
    var trips by remember{mutableStateOf(store.load())}
    var id by rememberSaveable{mutableStateOf("")}
    var tab by rememberSaveable{mutableIntStateOf(0)}
    var editing by rememberSaveable{mutableStateOf(false)}
    val t=trips.find{it.id==id}
    fun save(all:List<Trip>){store.save(all);trips=all}
    fun update(next:Trip){save(trips.map{if(it.id==next.id) next else it})}
    fun home(){id=""; tab=0}
    BackHandler(t!=null){if(tab==0) home() else tab=0}
    val type=Typography()
    MaterialTheme(colorScheme=lightColorScheme(primary=Blue, secondary=Orange,background=Paper,
        surface=Color.White, onSurface=Ink, onBackground=Ink, primaryContainer=Color(0xffdfebff),
        secondaryContainer=Color(0xffe7edff),onSecondaryContainer=Blue,outline=Muted),
        typography=type.copy(bodyLarge=type.bodyLarge.copy(fontFamily=face),
        bodyMedium=type.bodyMedium.copy(fontFamily=face),
        bodySmall=type.bodySmall.copy(fontFamily=face),
        titleLarge=type.titleLarge.copy(fontFamily=face),
        titleMedium=type.titleMedium.copy(fontFamily=face),
        titleSmall=type.titleSmall.copy(fontFamily=face),
        labelLarge=type.labelLarge.copy(fontFamily=face),
        labelMedium=type.labelMedium.copy(fontFamily=face),
        labelSmall=type.labelSmall.copy(fontFamily=face),
        headlineSmall=type.headlineSmall.copy(fontFamily=face))){
        val titles=listOf("Trip","Plan","Checks","Family")
        val icons=listOf(Icons.Rounded.Luggage,Icons.Rounded.Route,Icons.Rounded.Checklist,Icons.Rounded.Favorite)
        Scaffold(bottomBar={
            if(t!=null) NavigationBar(containerColor=Color.White,tonalElevation=0.dp){
                titles.forEachIndexed{i,title->
                    NavigationBarItem(selected=tab==i,onClick={tab=i},icon={Icon(icons[i],null)},
                        label={Text(title,fontWeight=FontWeight.SemiBold)})
                }
            }
        }){pad->
            Box(Modifier.fillMaxSize().padding(pad),contentAlignment=Alignment.TopCenter){
                if(t==null) TripShelf(trips,{id=it.id;tab=0},{editing=true})
                else key(t.id){
                    Column(Modifier.widthIn(max=640.dp).fillMaxSize()){
                        Row(Modifier.padding(horizontal=10.dp,vertical=4.dp), verticalAlignment=Alignment.CenterVertically){
                            IconButton(onClick=::home){Icon(Icons.Rounded.ArrowBackIosNew,"All trips",Modifier.size(19.dp))}
                            Text(t.title,Modifier.weight(1f),fontSize=20.sp,fontWeight=FontWeight.Bold,maxLines=1,overflow=TextOverflow.Ellipsis)
                            IconButton(onClick={editing=true}){Icon(Icons.Rounded.Edit,"Edit trip",Modifier.size(21.dp))}
                        }
                        key(tab){
                            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=20.dp).padding(bottom=30.dp),
                                verticalArrangement=Arrangement.spacedBy(14.dp)){
                                when(tab){
                                    0->Board(t,::update){tab=it}
                                    1->PlanScreen(t,::update)
                                    2->Checks(t,::update)
                                    3->Family(t,::update)
                                }
                            }
                        }
                    }
                }
            }
        }
        if(editing) TripForm(t,{editing=false},{
            if(t==null)save(listOf(it)+trips) else update(it)
            editing=false;id=it.id
        },{save(trips.filterNot{it.id==id});editing=false;home()})
    }
}
