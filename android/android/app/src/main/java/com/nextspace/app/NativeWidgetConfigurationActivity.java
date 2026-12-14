package com.nextspace.app;

import android.app.*;
import android.appwidget.AppWidgetManager;
import android.content.*;
import android.content.res.Configuration;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.*;
import android.widget.*;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.google.gson.*;
import java.util.*;

/** Native settings form. Choice catalog/defaults and all result selection come from shared core. */
public class NativeWidgetConfigurationActivity extends Activity {
    private int widgetId;
    private JsonObject config, catalog = new JsonObject();
    private LinearLayout body, section;
    private EditText title, query;
    private final Map<String,Spinner> spinners=new HashMap<>();
    private final Map<String,List<String>> values=new HashMap<>();
    private final Map<String,CheckBox> checks=new HashMap<>();
    private SeekBar transparency;
    private TextView error;
    private String account;
    private Context themed;
    private NativeWidgetSettings.Palette palette;
    private int dp(int value){return Math.round(value*getResources().getDisplayMetrics().density);}
    @Override public void onCreate(Bundle state){super.onCreate(state);setResult(RESULT_CANCELED);widgetId=getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,AppWidgetManager.INVALID_APPWIDGET_ID);if(!NativeWidgetProvider.owns(this,widgetId)){finish();return;}account=NativeWidgetStore.accountKey(this);load(true);}
    private void load(boolean project){
        try{if(account.isEmpty())throw new Exception("Open NextGlance and connect your account before adding a widget.");NativeWidgetStore store=new NativeWidgetStore(this);catalog=NativeWidgetPolicy.object(store.state(account),"catalog");config=store.config(widgetId);boolean existing=NativeWidgetPolicy.validConfig(config)&&account.equals(NativeWidgetPolicy.text(config,"accountKey",""));if(!existing)config=NativeWidgetPolicy.object(NativeWidgetPolicy.object(catalog,"defaults"),"calendar").deepCopy();
            if(!NativeWidgetPolicy.validConfig(config)){if(project){screen();label("Preparing saved widget choices\u2026");NativeWidgetProjector.schedule(this,()->{if(!isFinishing())load(false);});return;}throw new Exception("Open NextGlance once to prepare saved widget sources, then add the widget again.");}
            if(!existing){screen();TextView heading=label("Choose a widget page");heading.setTextSize(23);label("Each widget keeps its own sources, filters and appearance.");for(String page:new String[]{"overview","calendar","timeline","board","list","notes"}){Button button=button(page.substring(0,1).toUpperCase()+page.substring(1));button.setOnClickListener(v->{config=NativeWidgetPolicy.object(NativeWidgetPolicy.object(catalog,"defaults"),page).deepCopy();config.addProperty("widgetId",widgetId);build();});}Button cancel=button("Cancel");cancel.setOnClickListener(v->finish());return;}config.addProperty("widgetId",widgetId);build();
        }catch(Exception failure){screen();label(failure.getMessage());Button open=button("Open NextGlance");open.setOnClickListener(v->{startActivity(new Intent(this,MainActivity.class));finish();});Button close=button("Cancel");close.setOnClickListener(v->finish());}
    }
    private void screen(){
        boolean systemDark=(getResources().getConfiguration().uiMode&Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES;
        palette=NativeWidgetSettings.palette(catalog,systemDark);
        themed=new ContextThemeWrapper(this,palette.dark()?android.R.style.Theme_Material_NoActionBar:android.R.style.Theme_Material_Light_NoActionBar);
        ScrollView scroll=new ScrollView(themed);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(palette.canvas());
        body=new LinearLayout(themed);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(18),dp(12),dp(18),dp(24));
        body.setFocusableInTouchMode(true);
        section=body;
        scroll.addView(body);
        setContentView(scroll);
        WindowCompat.setDecorFitsSystemWindows(getWindow(),false);
        var bars=WindowCompat.getInsetsController(getWindow(),scroll);
        bars.setAppearanceLightStatusBars(!palette.dark());
        bars.setAppearanceLightNavigationBars(!palette.dark());
        getWindow().setStatusBarColor(palette.canvas());
        getWindow().setNavigationBarColor(palette.canvas());
        ViewCompat.setOnApplyWindowInsetsListener(scroll,(view,insets)->{
            var space=insets.getInsets(WindowInsetsCompat.Type.systemBars()|WindowInsetsCompat.Type.displayCutout()|WindowInsetsCompat.Type.ime());
            view.setPadding(space.left,space.top,space.right,space.bottom);
            return insets;
        });
        ViewCompat.requestApplyInsets(scroll);
        spinners.clear();values.clear();checks.clear();
    }
    private GradientDrawable surface(int fill){
        GradientDrawable shape=new GradientDrawable();
        shape.setColor(fill);shape.setCornerRadius(dp(10));shape.setStroke(dp(1),palette.border());return shape;
    }
    private void section(String heading){
        section=new LinearLayout(themed);
        section.setOrientation(LinearLayout.VERTICAL);
        section.setPadding(dp(14),dp(2),dp(14),dp(14));
        section.setBackground(surface(palette.surface()));
        var params=new LinearLayout.LayoutParams(-1,-2);params.topMargin=dp(12);
        body.addView(section,params);
        TextView header=label(heading);header.setTextSize(18);header.setTypeface(null,Typeface.BOLD);
        ViewCompat.setAccessibilityHeading(header,true);
    }
    private int surfaceColor(){return section==body?palette.canvas():palette.surface();}
    private TextView label(String value){
        TextView t=new TextView(themed);t.setText(value);t.setTextColor(NativeWidgetSettings.readable(palette.text(),surfaceColor()));
        t.setTextSize(14);t.setPadding(0,dp(10),0,dp(4));section.addView(t);return t;
    }
    private void labelFor(String name,View control){
        control.setId(View.generateViewId());label(name).setLabelFor(control.getId());
    }
    private EditText edit(String name,String value,int max){
        EditText e=new EditText(themed);labelFor(name,e);e.setSingleLine(true);e.setText(value);
        e.setTextColor(palette.text());e.setBackgroundTintList(ColorStateList.valueOf(palette.accent()));
        e.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(max)});e.setMinHeight(dp(48));section.addView(e);return e;
    }
    private Button button(String text){
        Button b=new Button(themed);b.setText(text);b.setAllCaps(false);b.setMinHeight(dp(48));
        b.setTextColor(NativeWidgetSettings.readable(palette.accent(),palette.surface()));
        b.setPadding(dp(12),dp(8),dp(12),dp(8));
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x44808080),surface(palette.surface()),null));
        var params=new LinearLayout.LayoutParams(-1,-2);params.topMargin=dp(6);section.addView(b,params);return b;
    }
    private ArrayAdapter<String> choices(List<String> names){
        var adapter=new ArrayAdapter<String>(themed,android.R.layout.simple_spinner_item,names){
            @Override public View getView(int i,View old,ViewGroup parent){return style(super.getView(i,old,parent));}
            @Override public View getDropDownView(int i,View old,ViewGroup parent){return style(super.getDropDownView(i,old,parent));}
            private View style(View item){
                if(item instanceof TextView text){text.setTextColor(palette.text());text.setSingleLine(false);text.setMinHeight(dp(48));text.setGravity(Gravity.CENTER_VERTICAL);}
                return item;
            }
        };
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);return adapter;
    }
    private Spinner choose(String key,String title,List<String> ids,List<String> labels,String selected){
        Spinner spinner=new Spinner(themed,Spinner.MODE_DROPDOWN);labelFor(title,spinner);
        spinner.setPopupBackgroundDrawable(new ColorDrawable(palette.surface()));
        spinner.setAdapter(choices(labels));spinner.setSelection(Math.max(0,ids.indexOf(selected)));
        spinner.setBackgroundTintList(ColorStateList.valueOf(palette.accent()));section.addView(spinner,new LinearLayout.LayoutParams(-1,-2));
        spinners.put(key,spinner);values.put(key,ids);return spinner;
    }
    private Spinner choose(String key,String title,String[] ids,String[] labels){return choose(key,title,List.of(ids),List.of(labels),NativeWidgetPolicy.text(config,key,ids[0]));}
    private String selected(String key){Spinner s=spinners.get(key);List<String> list=values.get(key);int i=s==null?-1:s.getSelectedItemPosition();return list==null||i<0||i>=list.size()?"":list.get(i);}
    private ColorStateList checkColors(){return new ColorStateList(new int[][]{{android.R.attr.state_checked},{}},new int[]{palette.accent(),palette.muted()});}
    private CheckBox check(String key,String text,boolean value){CheckBox c=new CheckBox(themed);c.setText(text);c.setChecked(value);c.setTextColor(palette.text());c.setButtonTintList(checkColors());c.setMinHeight(dp(48));section.addView(c);checks.put(key,c);return c;}
    private boolean contains(JsonArray list,String id){for(JsonElement e:list)if(e.isJsonPrimitive()&&id.equals(e.getAsString()))return true;return false;}
    private void checklistDialog(String heading,List<String> names,boolean[] checked,boolean exclusiveAll,Runnable apply){
        checklistDialog(heading,names,checked,exclusiveAll,apply,null);
    }
    private void checklistDialog(String heading,List<? extends CharSequence> names,boolean[] checked,boolean exclusiveAll,Runnable apply,EditText typed){
        var list=new ListView(themed);
        list.setChoiceMode(ListView.CHOICE_MODE_MULTIPLE);
        list.setBackgroundColor(palette.surface());
        list.setAdapter(new ArrayAdapter<CharSequence>(themed,android.R.layout.simple_list_item_multiple_choice,names.toArray(new CharSequence[0])){
            @Override public View getView(int position,View old,ViewGroup parent){
                CheckedTextView row=(CheckedTextView)super.getView(position,old,parent);
                row.setTextColor(palette.text());row.setCheckMarkTintList(checkColors());row.setSingleLine(false);row.setMinHeight(dp(48));
                return row;
            }
        });
        for(int i=0;i<checked.length;i++)list.setItemChecked(i,checked[i]);
        list.setOnItemClickListener((parent,item,index,id)->{
            checked[index]=list.isItemChecked(index);
            if(!exclusiveAll || !checked[index])return;
            if(index==0){
                for(int i=1;i<checked.length;i++){checked[i]=false;list.setItemChecked(i,false);}
            }else{
                checked[0]=false;list.setItemChecked(0,false);
            }
        });
        TextView caption=new TextView(themed);
        caption.setText(heading);caption.setTextSize(20);caption.setTypeface(null,Typeface.BOLD);
        caption.setTextColor(palette.text());caption.setPadding(dp(20),dp(16),dp(20),dp(10));
        ViewCompat.setAccessibilityHeading(caption,true);
        View content=list;
        if(typed!=null){
            LinearLayout panel=new LinearLayout(themed);panel.setOrientation(LinearLayout.VERTICAL);
            panel.addView(list,new LinearLayout.LayoutParams(-1,Math.min(dp(280),dp(48)*names.size())));
            panel.addView(typed,new LinearLayout.LayoutParams(-1,-2));content=panel;
        }
        var dialog=new AlertDialog.Builder(themed,palette.dark()?android.R.style.Theme_Material_Dialog_Alert:android.R.style.Theme_Material_Light_Dialog_Alert)
            .setCustomTitle(caption).setView(content).setNegativeButton("Cancel",null).setPositiveButton("Apply",(d,which)->apply.run()).create();
        dialog.show();
        dialog.getWindow().setBackgroundDrawable(surface(palette.surface()));
        int ink=NativeWidgetSettings.readable(palette.accent(),palette.surface());
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setTextColor(ink);dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setTextColor(ink);
    }
    private void sources(){
        Button b=button("");
        Runnable update=()->{
            int count=NativeWidgetPolicy.array(config,"collectionIds").size();
            String summary=NativeWidgetSettings.allSources(config)?"All in this Space":count==0?"None selected":count+" selected";
            b.setText("Sources · "+summary);
        };
        update.run();
        b.setOnClickListener(v->{
            var choices=NativeWidgetSettings.sources(catalog,config,selected("scopeId"));
            var ids=NativeWidgetSettings.ids(NativeWidgetPolicy.array(config,"collectionIds"));
            List<String> names=new ArrayList<>();
            names.add("All sources in this Space");
            boolean[] checked=new boolean[choices.size()+1];
            checked[0]=NativeWidgetSettings.allSources(config);
            for(int i=0;i<choices.size();i++){
                names.add(choices.get(i).label());checked[i+1]=ids.contains(choices.get(i).id());
            }
            checklistDialog("Sources",names,checked,true,()->{
                Set<String> selection=new LinkedHashSet<>();
                for(int i=0;i<choices.size();i++)if(checked[i+1])selection.add(choices.get(i).id());
                NativeWidgetSettings.setSources(config,checked[0],selection);update.run();noteChoices(selected("noteId"));
            });
        });
    }
    private JsonArray noteTags,workTags;
    private Button tagsButton;
    private static CharSequence tagLabel(String name){
        int accent=NativeWidgetPriority.tagAccent(name);
        if(accent==0)return name;
        var label=new SpannableString("\u25cf  "+name);
        label.setSpan(new ForegroundColorSpan(accent),0,1,Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return label;
    }
    private void updateTagButton(){
        if(tagsButton==null)return;
        boolean notes="notes".equals(selected("page"));
        JsonArray chosen=notes?noteTags:workTags;
        tagsButton.setText((notes?"Files tags":"Tags")+" \u00b7 "+(chosen.isEmpty()?"All":chosen.size()+" selected"));
    }
    private void tags(){
        boolean startedOnNotes="notes".equals(NativeWidgetPolicy.text(config,"page",""));
        noteTags=startedOnNotes?NativeWidgetPolicy.array(config,"tagNames").deepCopy():new JsonArray();
        workTags=startedOnNotes?new JsonArray():NativeWidgetPolicy.array(config,"tagNames").deepCopy();
        tagsButton=button("");updateTagButton();
        tagsButton.setOnClickListener(v->{
            boolean notes="notes".equals(selected("page"));
            JsonArray saved=notes?noteTags:workTags;
            List<String> names=NativeWidgetSettings.tagNames(catalog,saved,notes);
            boolean[] checked=new boolean[names.size()];
            for(int i=0;i<checked.length;i++)checked[i]=contains(saved,names.get(i));
            EditText typed=notes?new EditText(themed):null;
            if(typed!=null){
                typed.setSingleLine(true);typed.setHint("Enter another Files tag");typed.setContentDescription("Another Files tag");
                typed.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(255)});
            }
            List<CharSequence> labels=new ArrayList<>(names.size());
            for(String name:names)labels.add(tagLabel(name));
            checklistDialog(notes?"Files tags":"Tags",labels,checked,false,()->{
                List<String> chosen=new ArrayList<>();
                for(int i=0;i<checked.length;i++)if(checked[i])chosen.add(names.get(i));
                JsonArray values=NativeWidgetSettings.chosenTags(chosen,typed==null?"":typed.getText().toString());
                if(notes)noteTags=values;else workTags=values;
                updateTagButton();
            },typed);
        });
    }

    private void multiple(String key,String title,String catalogKey,String valueField){
        Button b=button("");
        Runnable update=()->{int count=NativeWidgetPolicy.array(config,key).size();b.setText(title+" · "+(count==0?"All":count+" selected"));};
        update.run();b.setOnClickListener(v->{
            List<String> ids=new ArrayList<>(),names=new ArrayList<>();String scope=selected("scopeId");
            for(JsonElement value:NativeWidgetPolicy.array(catalog,catalogKey)){
                JsonObject item=value.getAsJsonObject();
                if("statuses".equals(catalogKey)&&!scope.equals(NativeWidgetPolicy.text(item,"scopeId","all")))continue;
                ids.add(NativeWidgetPolicy.text(item,valueField,""));names.add(NativeWidgetPolicy.text(item,"title",""));
            }
            boolean[] checked=new boolean[ids.size()];
            for(int i=0;i<ids.size();i++)checked[i]=contains(NativeWidgetPolicy.array(config,key),ids.get(i));
            checklistDialog(title,names,checked,false,()->{
                JsonArray out=new JsonArray();
                for(int i=0;i<ids.size();i++)if(checked[i])out.add(ids.get(i));
                config.add(key,out);update.run();
            });
        });
    }
    private void savedGroupFilter(){
        List<String> names=NativeWidgetSettings.savedGroupNames(config,catalog);
        if(names.isEmpty())return;
        TextView legacy=label("Saved group filter · "+String.join(", ",names));
        Button clear=button("Clear saved group filter");
        clear.setOnClickListener(v->{config.add("projectIds",new JsonArray());legacy.setVisibility(View.GONE);clear.setVisibility(View.GONE);});
    }
    private void grouping(){
        List<String> ids=new ArrayList<>(List.of("planner","date","source","status","none"));
        List<String> names=new ArrayList<>(List.of("App hierarchy","Date","Source","Unified status","None"));
        String saved=NativeWidgetPolicy.text(config,"groupBy","planner");
        if("project".equals(saved)){ids.add(saved);names.add("Saved grouping");}
        choose("groupBy","Group by",ids,names,saved);
    }
    private void build(){
        screen();TextView heading=label("Widget settings");heading.setTextSize(24);heading.setTypeface(null,Typeface.BOLD);
        ViewCompat.setAccessibilityHeading(heading,true);
        JsonObject savedSnapshot=new NativeWidgetStore(this).snapshot(widgetId);
        if(!savedSnapshot.isEmpty())label(NativeWidgetProvider.fullFreshness(savedSnapshot)).setTextColor(palette.muted());
        section("Widget");title=edit("Name",NativeWidgetPolicy.text(config,"title","NextGlance"),80);
        choose("page","Page",new String[]{"overview","calendar","timeline","board","list","notes"},new String[]{"Overview","Calendar","Timeline","Board","List","Notes"});
        List<String> scopeIds=new ArrayList<>(),scopeLabels=new ArrayList<>();for(JsonElement value:NativeWidgetPolicy.array(catalog,"spaces")){JsonObject scope=value.getAsJsonObject();scopeIds.add(NativeWidgetPolicy.text(scope,"id",""));scopeLabels.add(NativeWidgetPolicy.text(scope,"title",""));}if(!scopeIds.contains("all")){scopeIds.add(0,"all");scopeLabels.add(0,"My overview");}String currentScope=NativeWidgetPolicy.text(config,"scopeId","all");if(!scopeIds.contains(currentScope)){scopeIds.add(currentScope);scopeLabels.add("Unavailable Space");}choose("scopeId","Space",scopeIds,scopeLabels,currentScope);
        sources();
        String pinned=NativeWidgetPolicy.text(config,"noteId","");
        choose("noteId","Notes collection or pinned note",List.of(""),List.of("Notes collection"),"");
        noteChoices(pinned);
        spinners.get("scopeId").setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            public void onNothingSelected(AdapterView<?> parent){}
            public void onItemSelected(AdapterView<?> parent,View view,int position,long id){noteChoices(selected("noteId"));}
        });
        section("Filters");
        label("Include");JsonArray kinds=NativeWidgetPolicy.array(config,"kinds");check("event","Calendar events",contains(kinds,"event"));check("task","Tasks",contains(kinds,"task"));check("card","Deck cards",contains(kinds,"card"));
        label("Board displays Tasks and Deck cards. Select at least one supported item type.");spinners.get("page").setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){public void onNothingSelected(AdapterView<?> parent){}public void onItemSelected(AdapterView<?> parent,View view,int position,long id){CheckBox event=checks.get("event");boolean board="board".equals(selected("page"));event.setEnabled(!board);if(board)event.setChecked(false);calendarChoices();}});
        multiple("statusIds","Unified statuses","statuses","id");savedGroupFilter();tags();
        choose("assignment","Assignment",new String[]{"all","me"},new String[]{"Everyone","Me"});check("includeUnassigned","Include unassigned",NativeWidgetPolicy.flag(config,"includeUnassigned",true));check("showCompleted","Show completed tasks",NativeWidgetPolicy.flag(config,"showCompleted",false));check("groupLinkedTasks","Group linked tasks with Deck cards",NativeWidgetPolicy.flag(config,"groupLinkedTasks",true));
        check("hideUnscheduled","Hide unscheduled work in Timeline",NativeWidgetPolicy.flag(config,"hideUnscheduled",false));
        query=edit("Search text",NativeWidgetPolicy.text(config,"query",""),2000);
        section("Display");
        check("showPriorityQuadrant","Show priority quadrant",NativeWidgetPolicy.flag(config,"showPriorityQuadrant",false));
        choose("dateRange","Dates",new String[]{"all","today","week","month","overdue"},new String[]{"All dates","Today","Next 7 days","Next 31 days","Overdue"});grouping();choose("sort","Sort",new String[]{"date","title"},new String[]{"Date","Title"});choose("calendarLayout","Calendar layout",new String[]{"agenda","day","week","month"},new String[]{"Agenda","Day","Week","Month"});calendarChoices();choose("density","Density",new String[]{"compact","comfortable"},new String[]{"Compact","Comfortable"});choose("theme","Widget theme",new String[]{"system","light","dark"},new String[]{"System","Light","Dark"});
        TextView alpha=label("Background transparency: "+NativeWidgetPolicy.number(config,"transparency",32)+"%");transparency=new SeekBar(themed);transparency.setMax(50);transparency.setProgress(NativeWidgetPolicy.number(config,"transparency",32));transparency.setContentDescription("Background transparency");transparency.setThumbTintList(ColorStateList.valueOf(palette.accent()));transparency.setProgressTintList(ColorStateList.valueOf(palette.accent()));section.addView(transparency,new LinearLayout.LayoutParams(-1,dp(48)));transparency.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){public void onProgressChanged(SeekBar b,int n,boolean user){alpha.setText("Background transparency: "+n+"%");}public void onStartTrackingTouch(SeekBar b){}public void onStopTrackingTouch(SeekBar b){}});
        section("Creation destinations");for(String kind:new String[]{"event","task","card","note"})destination(kind);
        section=body;error=label("");error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);error.setTextColor(palette.error());error.setVisibility(View.GONE);
        Button save=button("Save widget");save.setTextColor(palette.onAccent());save.setBackground(new RippleDrawable(ColorStateList.valueOf(0x44808080),surface(palette.accent()),null));save.setOnClickListener(v->save());
        Button cancel=button("Cancel");cancel.setOnClickListener(v->finish());
    }
    private void noteChoices(String pinned){
        Spinner spinner=spinners.get("noteId");
        if(spinner==null)return;
        var choices=NativeWidgetSettings.notes(catalog,config,selected("scopeId"),pinned);
        List<String> ids=new ArrayList<>(),labels=new ArrayList<>();
        for(var choice:choices){ids.add(choice.id());labels.add(choice.label());}
        spinner.setAdapter(choices(labels));
        values.put("noteId",ids);
        spinner.setSelection(Math.max(0,ids.indexOf(pinned)));
    }
    private void calendarChoices(){
        updateTagButton();
        Spinner notes=spinners.get("noteId");
        if(notes!=null){
            boolean shown="notes".equals(selected("page"));ViewGroup parent=(ViewGroup)notes.getParent();
            notes.setVisibility(shown?View.VISIBLE:View.GONE);
            for(int i=0;i<parent.getChildCount();i++){View view=parent.getChildAt(i);if(view.getLabelFor()==notes.getId())view.setVisibility(notes.getVisibility());}
        }
        if(checks.containsKey("hideUnscheduled"))checks.get("hideUnscheduled").setVisibility("timeline".equals(selected("page"))?View.VISIBLE:View.GONE);
        if(checks.containsKey("groupLinkedTasks"))checks.get("groupLinkedTasks").setVisibility("board".equals(selected("page"))?View.VISIBLE:View.GONE);
        if(checks.containsKey("showPriorityQuadrant"))checks.get("showPriorityQuadrant").setVisibility("notes".equals(selected("page"))?View.GONE:View.VISIBLE);
        Spinner spinner=spinners.get("calendarLayout");if(spinner==null)return;
        String current=selected("calendarLayout");if(current.isEmpty())current=NativeWidgetPolicy.text(config,"calendarLayout","week");
        // An older Overview agenda/month value displays Week but remains saved until the user chooses Today.
        var choices=NativeWidgetPresentation.calendarChoices(selected("page"),current);List<String> ids=choices.ids(),labels=choices.labels();
        spinner.setAdapter(choices(labels));values.put("calendarLayout",ids);spinner.setSelection(Math.max(0,ids.indexOf(current)));
    }
    private void destination(String kind){List<String> ids=new ArrayList<>(List.of("")),labels=new ArrayList<>(List.of("Choose when creating"));for(JsonElement e:NativeWidgetPolicy.array(catalog,"sources")){JsonObject s=e.getAsJsonObject();if(!kind.equals(NativeWidgetPolicy.text(s,"kind",""))||NativeWidgetPolicy.flag(s,"readonly",false))continue;String id=NativeWidgetPolicy.text(s,"id","");if("card".equals(kind)){for(JsonElement st:NativeWidgetPolicy.array(s,"stacks")){JsonObject stack=st.getAsJsonObject();ids.add(id+"\n"+NativeWidgetPolicy.text(stack,"id",""));labels.add(NativeWidgetPolicy.text(s,"title","")+" \u00b7 "+NativeWidgetPolicy.text(stack,"title",""));}}else{ids.add(id);labels.add(NativeWidgetPolicy.text(s,"title",""));}}JsonObject saved=NativeWidgetPolicy.object(NativeWidgetPolicy.object(config,"creationDefaults"),kind);String selected=NativeWidgetPolicy.text(saved,"collectionId","");if("card".equals(kind)&&!selected.isEmpty())selected+="\n"+NativeWidgetPolicy.text(saved,"stackId","");choose("create-"+kind,kind.equals("event")?"Calendar":kind.equals("task")?"Task list":kind.equals("note")?"Notes folder":"Deck board / stack",ids,labels,selected);}
    private void save(){
        try{
            if(!NativeWidgetProvider.owns(this,widgetId)||!account.equals(NativeWidgetStore.accountKey(this)))
                throw new IllegalStateException("The widget or account changed. Please reopen setup.");
            String name=title.getText().toString().trim();
            if(name.isEmpty())throw new IllegalArgumentException("Enter a widget name.");
            JsonObject out=config.deepCopy();
            NativeWidgetSettings.setSources(out,NativeWidgetSettings.allSources(config),
                NativeWidgetSettings.ids(NativeWidgetPolicy.array(config,"collectionIds")));
            out.addProperty("title",name);
            out.addProperty("query",query.getText().toString());
            for(String key:spinners.keySet())if(!key.startsWith("create-"))out.addProperty(key,selected(key));

            JsonArray kinds=new JsonArray();
            for(String kind:List.of("event","task","card"))if(checks.get(kind).isChecked())kinds.add(kind);
            if("notes".equals(selected("page"))){
                kinds=new JsonArray();kinds.add("note");
                if(selected("noteId").isEmpty())out.remove("noteId");
            }else{
                out.remove("noteId");
                if(kinds.isEmpty())throw new IllegalArgumentException("Choose at least one supported item type.");
            }
            out.add("kinds",kinds);out.add("tagNames","notes".equals(selected("page"))?noteTags:workTags);
            for(String key:List.of("includeUnassigned","showCompleted","groupLinkedTasks","hideUnscheduled","showPriorityQuadrant"))
                out.addProperty(key,checks.get(key).isChecked());
            out.addProperty("transparency",transparency.getProgress());
            JsonObject destinations=new JsonObject();
            for(String kind:("notes".equals(selected("page"))?List.of("note"):List.of("event","task","card"))){
                String value=selected("create-"+kind);
                if(value.isEmpty())continue;
                String[] parts=value.split("\n",2);
                JsonObject target=new JsonObject();
                target.addProperty("collectionId",parts[0]);
                if(parts.length==2)target.addProperty("stackId",parts[1]);
                destinations.add(kind,target);
            }
            out.add("creationDefaults",destinations);
            new NativeWidgetStore(this).save(widgetId,out);
            NativeWidgetProvider.update(this,widgetId);
            NativeWidgetProjector.configurationChanged(this);
            setResult(RESULT_OK,new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,widgetId));
            finish();
        }catch(Exception failure){
            error.setVisibility(View.VISIBLE);
            error.setText(failure.getMessage());
        }
    }
}
