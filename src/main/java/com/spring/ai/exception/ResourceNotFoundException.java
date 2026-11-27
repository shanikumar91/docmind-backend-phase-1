package com.spring.ai.exception;

public class ResourceNotFoundException extends RuntimeException{
    public ResourceNotFoundException(){
        super("Resource you are not looking not found");
    }
    public ResourceNotFoundException(String message){
        super(message);
    }
    public ResourceNotFoundException(String message , Throwable ex){
        super(message, ex);
    }
}
